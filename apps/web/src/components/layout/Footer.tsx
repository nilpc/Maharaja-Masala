import Link from "next/link";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="foot">
          <div>
            <img
              src="/images/brand.svg"
              alt="Maharaja Masala"
              className="brand"
              width={2008}
              height={736}
              style={{ filter: "brightness(0) invert(1)", marginBottom: 14 }}
            />
            <p style={{ color: "#f2e8d6", maxWidth: 320, margin: 0 }}>
              Star Food Udyog, Opposite Goshala, Kathal Road, Silchar, Cachar,
              Assam 788005.
            </p>
          </div>
          <div>
            <strong>Shop</strong>
            <Link href="/products" prefetch={false}>All spices</Link>
            <Link href="/products/ground-spices" prefetch={false}>Ground spices</Link>
            <Link href="/products/whole-spices" prefetch={false}>Whole spices</Link>
            <Link href="/products/dry-chillies" prefetch={false}>Dry chillies</Link>
            <Link href="/products/besan-flours" prefetch={false}>Besan &amp; flours</Link>
            <Link href="/guide" prefetch={false}>Spice guide</Link>
            <Link href="/quality" prefetch={false}>Quality &amp; process</Link>
          </div>
          <div>
            <strong>Business</strong>
            <Link href="/bulk" prefetch={false}>Wholesale orders</Link>
            <Link href="/contact?topic=distributor" prefetch={false}>Become a distributor</Link>
            <Link href="/account" prefetch={false}>Track orders</Link>
            <Link href="/admin" prefetch={false}>Seller console</Link>
            <Link href="/deliveries" prefetch={false}>Partner deliveries</Link>
          </div>
          <div>
            <strong>Support</strong>
            <Link href="/recipes" prefetch={false}>Recipes</Link>
            <Link href="/our-story" prefetch={false}>Our story</Link>
            <Link href="/contact" prefetch={false}>Contact us</Link>
            <Link href="/faq" prefetch={false}>FAQs</Link>
            <Link href="/shipping" prefetch={false}>Shipping &amp; cancellations</Link>
            <Link href="/terms" prefetch={false}>Terms</Link>
            <Link href="/privacy" prefetch={false}>Privacy</Link>
          </div>
        </div>
        <div className="fine row">
          <span>© {new Date().getFullYear()} Maharaja Masala · Star Food Udyog</span>
          <span>Silchar, Assam · Approve your quote. Pay on delivery.</span>
        </div>
      </div>
    </footer>
  );
}
