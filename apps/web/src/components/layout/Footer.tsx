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
              style={{ filter: "brightness(0) invert(1)", marginBottom: 14 }}
            />
            <p style={{ color: "#f2e8d6", maxWidth: 320, margin: 0 }}>
              Star Food Udyog, Opposite Goshala, Kathal Road, Silchar, Cachar,
              Assam 788005.
            </p>
          </div>
          <div>
            <strong>Shop</strong>
            <Link href="/products">All spices</Link>
            <Link href="/products/ground-spices">Ground spices</Link>
            <Link href="/products/whole-spices">Whole spices</Link>
            <Link href="/products/dry-chillies">Dry chillies</Link>
            <Link href="/products/besan-flours">Besan &amp; flours</Link>
            <Link href="/guide">Spice guide</Link>
            <Link href="/quality">Quality &amp; process</Link>
          </div>
          <div>
            <strong>Business</strong>
            <Link href="/bulk">Wholesale orders</Link>
            <Link href="/contact?topic=distributor">Become a distributor</Link>
            <Link href="/account">Track orders</Link>
            <Link href="/admin">Seller console</Link>
            <Link href="/deliveries">Partner deliveries</Link>
          </div>
          <div>
            <strong>Support</strong>
            <Link href="/recipes">Recipes</Link>
            <Link href="/our-story">Our story</Link>
            <Link href="/contact">Contact us</Link>
            <Link href="/faq">FAQs</Link>
            <Link href="/shipping">Shipping &amp; cancellations</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
          </div>
        </div>
        <div className="fine row">
          <span>© {new Date().getFullYear()} Maharaja Masala · Star Food Udyog</span>
          <span>Silchar, Assam · Cash on delivery quote workflow</span>
        </div>
      </div>
    </footer>
  );
}
