import { Inject, Injectable } from "@nestjs/common";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { PublicUser, SessionResponse } from "@maharaja/shared";
import { AppConfigService } from "../common/config.service";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import { check, emailOf, hash, isId } from "../common/errors";
import { MailService } from "../common/mail.service";
import { GOOGLE_CLIENT, type GoogleVerifier } from "../common/tokens";

@Injectable()
export class AuthService {
  constructor(
    private readonly config: AppConfigService,
    private readonly db: DatabaseService,
    private readonly mail: MailService,
    @Inject(GOOGLE_CLIENT) private readonly google: GoogleVerifier,
  ) {}

  codeHash(email: string, code: string): string {
    return createHmac("sha256", this.config.key)
      .update(email + "|" + code)
      .digest("hex");
  }

  isSeller(u: ShopUserRow | null | undefined): boolean {
    return Boolean(
      u &&
        this.config.sellerGoogleSub &&
        u.google_sub === this.config.sellerGoogleSub &&
        u.via_google,
    );
  }

  async isPartner(u: ShopUserRow | null | undefined): Promise<boolean> {
    if (!u?.via_google || !this.db.enabled) return false;
    const row = await this.db.one(
      "SELECT customer_id FROM shop_delivery_partners WHERE customer_id=$1 AND active",
      [u.id],
    );
    return Boolean(row);
  }

  async who(req: Request & { shopUser?: ShopUserRow | null }): Promise<ShopUserRow | null> {
    if (req.shopUser) return req.shopUser;
    const sid = req.cookies?.shop;
    if (!sid || !this.db.enabled) return null;
    const digest = hash(sid);
    const u = await this.db.one<ShopUserRow>(
      "SELECT c.*,s.google_login AS via_google, s.seen,s.started FROM shop_sessions s JOIN shop_customers c ON c.id=s.customer WHERE s.digest=$1 AND s.expires>now()",
      [digest],
    );
    if (!u) return null;
    if (u.via_google && (this.isSeller(u) || (await this.isPartner(u)))) {
      const seenMs = new Date(u.seen || 0).getTime();
      const startedMs = new Date(u.started || 0).getTime();
      if (Date.now() - seenMs > 1800000 || Date.now() - startedMs > 43200000) {
        await this.db.rows("DELETE FROM shop_sessions WHERE digest=$1", [digest]);
        return null;
      }
      if (req.method === "POST" || req.path.endsWith("/session")) {
        await this.db.rows(
          "UPDATE shop_sessions SET seen=now() WHERE digest=$1",
          [digest],
        );
      }
    }
    req.shopUser = u;
    return u;
  }

  async required(req: Request & { shopUser?: ShopUserRow | null }): Promise<ShopUserRow> {
    const u = await this.who(req);
    check(u, "Please verify your email or sign in again.", 401);
    return u;
  }

  async requireSeller(req: Request & { shopUser?: ShopUserRow | null }): Promise<ShopUserRow> {
    const u = await this.required(req);
    check(this.isSeller(u), "Seller access required.", 403);
    return u;
  }

  async requirePartner(req: Request & { shopUser?: ShopUserRow | null }): Promise<ShopUserRow> {
    const u = await this.required(req);
    check(await this.isPartner(u), "Delivery partner access required.", 403);
    return u;
  }

  async publicUser(u: ShopUserRow | null | undefined): Promise<PublicUser | null> {
    if (!u) return null;
    return {
      email: u.email,
      profile: u.profile || {},
      seller: this.isSeller(u),
      deliveryPartner: await this.isPartner(u),
    };
  }

  private async login(
    req: Request,
    res: Response,
    email: string,
    sub: string | null = null,
  ): Promise<{ user: PublicUser | null }> {
    const user = await this.db.one<ShopUserRow>(
      `INSERT INTO shop_customers(id,email,google_sub) VALUES($1,$2,$3)
       ON CONFLICT(email) DO UPDATE SET google_sub=COALESCE(shop_customers.google_sub,EXCLUDED.google_sub)
       WHERE EXCLUDED.google_sub IS NULL OR shop_customers.google_sub IS NULL OR shop_customers.google_sub=EXCLUDED.google_sub
       RETURNING *`,
      [randomUUID(), email, sub],
    );
    check(user, "Please sign in by email.", 403);
    const id = randomUUID();
    await this.db.rows(
      "DELETE FROM shop_sessions WHERE expires<=now() OR digest=$1",
      [hash(req.cookies?.shop || "")],
    );
    await this.db.rows(
      "INSERT INTO shop_sessions(digest,customer,expires,google_login,device) VALUES($1,$2,now()+interval '14 days',$3,$4)",
      [
        hash(id),
        user.id,
        Boolean(sub),
        String(req.headers["user-agent"] || "Unknown device").slice(0, 180),
      ],
    );
    res.cookie("shop", id, { ...this.config.cookieOptions, maxAge: 14 * 86400000 });
    return { user: await this.publicUser({ ...user, via_google: Boolean(sub) }) };
  }

  async issueGuestSession(
    req: Request,
    res: Response,
    customerId: string,
    maxAgeDays = 30,
  ): Promise<void> {
    const id = randomUUID();
    const maxAgeMs = maxAgeDays * 86400000;
    await this.db.rows(
      "DELETE FROM shop_sessions WHERE expires<=now() OR digest=$1",
      [hash(req.cookies?.shop || "")],
    );
    await this.db.rows(
      "INSERT INTO shop_sessions(digest,customer,expires,google_login,device) VALUES($1,$2,now() + ($3 * interval '1 day'),false,$4)",
      [
        hash(id),
        customerId,
        maxAgeDays,
        String(req.headers["user-agent"] || "Unknown device").slice(0, 180),
      ],
    );
    res.cookie("shop", id, { ...this.config.cookieOptions, maxAge: maxAgeMs });
  }

  async getSession(req: Request, res: Response): Promise<SessionResponse> {
    const nonce = isId(req.cookies?.googleNonce)
      ? req.cookies.googleNonce
      : randomUUID();
    if (this.db.enabled && this.config.clientId) {
      res.cookie("googleNonce", nonce, {
        ...this.config.cookieOptions,
        maxAge: 3600000,
      });
    }
    return {
      enabled: this.db.enabled,
      emailLogin: this.config.otp,
      clientId: this.db.enabled ? this.config.clientId : "",
      nonce,
      user: await this.publicUser(await this.who(req)),
    };
  }

  async logout(req: Request, res: Response): Promise<{ ok: true }> {
    if (this.db.enabled && req.cookies?.shop) {
      await this.db.rows("DELETE FROM shop_sessions WHERE digest=$1", [
        hash(req.cookies.shop),
      ]);
    }
    res.clearCookie("shop", this.config.cookieOptions);
    return { ok: true };
  }

  async logoutAll(user: ShopUserRow, res: Response): Promise<{ ok: true }> {
    await this.db.rows("DELETE FROM shop_sessions WHERE customer=$1", [user.id]);
    res.clearCookie("shop", this.config.cookieOptions);
    return { ok: true };
  }

  async startEmailOtp(rawEmail: string): Promise<{ ok: true }> {
    check(this.config.otp, "Email sign-in is not configured.", 503);
    const email = emailOf(rawEmail);
    const code = String(randomInt(100000, 1000000));
    const digest = this.codeHash(email, code);
    await this.db.rows("DELETE FROM shop_codes WHERE issued < now()-interval '1 day'");
    const created = await this.db.one(
      `INSERT INTO shop_codes(email,digest) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET digest=EXCLUDED.digest,issued=now(),attempts=0,consumed=false WHERE shop_codes.issued < now()-interval '60 seconds' RETURNING email`,
      [email, digest],
    );
    check(created, "Wait one minute before requesting a new code.", 429);
    try {
      await this.mail.sendCode(email, code);
    } catch {
      await this.db.rows(
        "DELETE FROM shop_codes WHERE email=$1 AND digest=$2",
        [email, digest],
      );
      check(false, "Email could not be delivered. Try again.", 503);
    }
    return { ok: true };
  }

  async verifyEmailOtp(
    req: Request,
    res: Response,
    rawEmail: string,
    code: string,
  ): Promise<{ user: PublicUser | null }> {
    check(this.config.otp, "Email sign-in is not configured.", 503);
    const email = emailOf(rawEmail);
    check(
      typeof code === "string" && /^\d{6}$/.test(code),
      "Enter all six digits.",
    );
    const verified = await this.db.one<{ consumed: boolean }>(
      `UPDATE shop_codes SET attempts=attempts+1,consumed=(digest=$2) WHERE email=$1 AND NOT consumed AND attempts<5 AND issued>now()-interval '10 minutes' RETURNING consumed`,
      [email, this.codeHash(email, code)],
    );
    check(
      verified?.consumed,
      "Invalid or expired code. Request a new code if needed.",
      401,
    );
    return this.login(req, res, email);
  }

  async loginWithGoogle(
    req: Request,
    res: Response,
    credential: string,
  ): Promise<{ user: PublicUser | null }> {
    check(
      this.db.enabled && this.config.clientId,
      "Google sign-in is not configured.",
      503,
    );
    const fail = "Google verification failed. Reload or use an email code.";
    check(
      typeof credential === "string" && req.cookies?.googleNonce,
      fail,
      401,
    );
    const ticket = await this.google
      .verifyIdToken({ idToken: credential, audience: this.config.clientId })
      .catch(() => null);
    const p = ticket?.getPayload();
    check(
      p?.sub &&
        p.email_verified === true &&
        p.nonce === req.cookies.googleNonce,
      fail,
      401,
    );
    const email = emailOf(p.email);
    check(
      email.endsWith("@gmail.com") || p.hd,
      "For this Google address, please sign in with an email code.",
      403,
    );
    const existing = await this.db.one<{ email: string }>(
      "SELECT email FROM shop_customers WHERE google_sub=$1",
      [p.sub],
    );
    check(
      !existing || existing.email === email,
      "Google email has changed. Use email verification.",
      403,
    );
    res.clearCookie("googleNonce", this.config.cookieOptions);
    return this.login(req, res, email, p.sub);
  }
}
