"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useStore } from "@/context/StoreContext";
import { Icon } from "@/components/ui/Icons";

const MEGA_GROUPS: Record<string, { links: Array<[string, string]>; image: string }> = {
  Shop: {
    image: "/images/spices-768.webp",
    links: [
      ["/products", "All spices"],
      ["/products/ground-spices", "Ground spices"],
      ["/products/whole-spices", "Whole spices"],
      ["/products/dry-chillies", "Dry chillies"],
      ["/products/besan-flours", "Besan & flours"],
      ["/guide", "Spice guide"],
    ],
  },
  Wholesale: {
    image: "/images/hero.webp",
    links: [
      ["/bulk", "Wholesale catalogue"],
      ["/contact?topic=distributor", "Become a distributor"],
      ["/account", "Track orders"],
    ],
  },
  Story: {
    image: "/images/harvest.webp",
    links: [
      ["/our-story", "Our story"],
      ["/quality", "Quality & process"],
    ],
  },
  All: {
    image: "/images/story.webp",
    links: [
      ["/products", "All spices"],
      ["/products/ground-spices", "Ground spices"],
      ["/products/whole-spices", "Whole spices"],
      ["/products/dry-chillies", "Dry chillies"],
      ["/products/besan-flours", "Besan & flours"],
      ["/recipes", "Recipes"],
      ["/bulk", "Wholesale"],
      ["/our-story", "Our story"],
      ["/guide", "Spice guide"],
      ["/quality", "Quality & process"],
      ["/wishlist", "Wishlist"],
      ["/account", "Account"],
      ["/contact", "Contact"],
    ],
  },
};

export function Header() {
  const pathname = usePathname();
  const { cartCount, saved, setBagOpen, setSearchOpen } = useStore();
  const [menuGroup, setMenuGroup] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMenuGroup(null);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuGroup(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMenuGroup(null);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const toggleGroup = (key: string) =>
    setMenuGroup((prev) => (prev === key ? null : key));

  const isShopActive =
    pathname.startsWith("/products") || pathname === "/guide";
  const isWholesaleActive = pathname === "/bulk";
  const isStoryActive = pathname === "/our-story" || pathname === "/quality";

  return (
    <header className="site-header" ref={headerRef}>
      <div className="wrap row">
        <Link href="/" prefetch={false} aria-label="Maharaja Masala home">
          <img
            src="/images/brand.svg"
            alt="Maharaja Masala"
            className="brand"
            width={168}
            height={44}
          />
        </Link>

        <nav aria-label="Primary navigation">
          <Link
            href="/"
            prefetch={false}
            className={pathname === "/" ? "active" : undefined}
            aria-current={pathname === "/" ? "page" : undefined}
          >
            Home
          </Link>
          <button
            type="button"
            className={isShopActive ? "active" : undefined}
            aria-expanded={menuGroup === "Shop"}
            aria-controls="menu"
            onClick={() => toggleGroup("Shop")}
          >
            Shop <Icon name="chevron" />
          </button>
          <Link
            href="/recipes"
            prefetch={false}
            className={pathname.startsWith("/recipes") ? "active" : undefined}
            aria-current={pathname.startsWith("/recipes") ? "page" : undefined}
          >
            Recipes
          </Link>
          <button
            type="button"
            className={isWholesaleActive ? "active" : undefined}
            aria-expanded={menuGroup === "Wholesale"}
            aria-controls="menu"
            onClick={() => toggleGroup("Wholesale")}
          >
            Wholesale <Icon name="chevron" />
          </button>
          <button
            type="button"
            className={isStoryActive ? "active" : undefined}
            aria-expanded={menuGroup === "Story"}
            aria-controls="menu"
            onClick={() => toggleGroup("Story")}
          >
            Our story <Icon name="chevron" />
          </button>
          <Link
            href="/contact"
            prefetch={false}
            className={pathname === "/contact" ? "active" : undefined}
            aria-current={pathname === "/contact" ? "page" : undefined}
          >
            Contact
          </Link>
        </nav>

        <div className="actions">
          <button
            type="button"
            aria-label="Search spices"
            onClick={() => setSearchOpen(true)}
          >
            <Icon name="search" />
          </button>
          <Link
            href="/wishlist"
            prefetch={false}
            aria-label={saved.length > 0 ? `Wishlist (${saved.length})` : "Wishlist"}
            aria-current={pathname === "/wishlist" ? "page" : undefined}
            className={[
              saved.length > 0 ? "liked" : "",
              pathname === "/wishlist" ? "active" : "",
            ]
              .filter(Boolean)
              .join(" ") || undefined}
          >
            <Icon name="heart" />
            {saved.length > 0 && <b className="badge-dot">{saved.length}</b>}
          </Link>
          <Link
            href="/account"
            prefetch={false}
            aria-label="Account"
            aria-current={pathname === "/account" ? "page" : undefined}
            className={pathname === "/account" ? "active" : undefined}
          >
            <Icon name="user" />
          </Link>
          <button
            type="button"
            data-do="bag"
            aria-label={`${cartCount} items, open quote bag`}
            onClick={() => setBagOpen(true)}
          >
            <Icon name="bag" />
            <b id="count">{cartCount}</b>
          </button>
          <button
            type="button"
            className="mobile-only"
            aria-label="Open menu"
            aria-expanded={menuGroup === "All"}
            aria-controls="menu"
            onClick={() => toggleGroup("All")}
          >
            <Icon name="menu" />
          </button>
        </div>
      </div>

      {menuGroup && (
        <div id="menu">
          <div className="wrap mega">
            <div className="links">
              {MEGA_GROUPS[menuGroup].links.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  onClick={() => setMenuGroup(null)}
                >
                  {label}
                </Link>
              ))}
            </div>
            <img src={MEGA_GROUPS[menuGroup].image} alt="" />
          </div>
        </div>
      )}
    </header>
  );
}
