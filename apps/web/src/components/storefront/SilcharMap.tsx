"use client";

import { Icon } from "@/components/ui/Icons";
import { useStore } from "@/context/StoreContext";

const ADDRESS =
  "Star Food Udyog, Opposite Goshala, Kathal Road, Silchar, Cachar, Assam 788005";
const MAPS_URL =
  "https://www.google.com/maps/search/?api=1&query=" +
  encodeURIComponent("Silchar Gaushala, Kathal Road, Silchar, Assam, India");

export function SilcharMap() {
  const { showToast } = useStore();

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(ADDRESS);
      showToast("Address copied");
    } catch {
      showToast(ADDRESS);
    }
  };

  return (
    <section className="wrap location">
      <div className="visit">
        <small>Contact Maharaja</small>
        <h2>
          Find us in
          <br />
          <em className="italic">Silchar.</em>
        </h2>
        <div className="address">
          <Icon name="pin" />
          <div>
            <h3>Star Food Udyog</h3>
            <address>
              Opposite Goshala, Kathal Road
              <br />
              Silchar, Cachar, Assam 788005
            </address>
          </div>
        </div>
        <div className="pair">
          <a
            className="cta"
            href={MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Maps ↗
          </a>
          <button
            type="button"
            className="line"
            id="copyAddress"
            onClick={() => void copyAddress()}
          >
            Copy address
          </button>
        </div>
      </div>

      <div className="mapFrame">
        <a
          className="illustration"
          href={MAPS_URL}
          aria-label="Search for the Goshala landmark on Google Maps"
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg
            className="landscape"
            aria-hidden="true"
            viewBox="0 0 640 410"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <pattern
                id="groves"
                width="34"
                height="32"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(24)"
              >
                <circle cx="14" cy="14" r="9" fill="#d6d5b8" />
                <circle cx="12" cy="12" r="8" fill="#e3e4c9" />
              </pattern>
              <pattern
                id="lines"
                width="12"
                height="12"
                patternTransform="rotate(35)"
                patternUnits="userSpaceOnUse"
              >
                <path d="M0 0V12" stroke="#e6d7bc" strokeWidth="3" />
              </pattern>
              <g id="grove">
                <circle r="22" fill="#d2d3ab" />
                <circle cx="-4" cy="-4" r="20" fill="#dfe2be" stroke="#bfc393" />
                <path
                  d="M-8 -17Q-22 -10 -16 3"
                  fill="none"
                  stroke="#f8f7df"
                  strokeWidth="2"
                />
              </g>
              <g id="pairTree">
                <use href="#grove" />
                <use href="#grove" x="35" y="14" />
              </g>
            </defs>
            <rect width="640" height="410" fill="#f1e8d4" />
            <path
              d="M-20 0H200L130 132L0 145ZM480 420L550 296H660V430Z"
              fill="url(#groves)"
            />
            <path
              d="M0 294L126 281L174 435H0ZM461 0H650V114L505 136Z"
              fill="url(#lines)"
            />
            <g fill="none" stroke="#fffaf0" strokeWidth="10">
              <path d="M204 -6L114 168M449 -20L524 169M123 241L182 427M554 239L458 430" />
            </g>
            <g fill="#ddcbb0" stroke="#ccba9a" strokeWidth="1.4">
              <path d="M81 296h32v37H81zM34 325h37v53H34zM84 344h42v30H84zM529 46h39v43h-39zM578 51h30v71h-30zM530 103h30v26h-30z" />
            </g>
            <use href="#pairTree" x="154" y="130" />
            <use href="#pairTree" x="475" y="123" />
            <use href="#pairTree" x="161" y="277" />
            <use href="#pairTree" x="475" y="290" />
            <use href="#grove" x="431" y="352" />
            <use href="#grove" x="204" y="355" />
            <path d="M0 205H640" stroke="#d8bd8a" strokeWidth="62" />
            <path d="M0 205H640" stroke="#fffaf0" strokeWidth="57" />
            <path d="M0 205H640" stroke="#e4c48f" strokeWidth="39" />
            <path
              d="M0 205H640"
              stroke="#fff7da"
              strokeDasharray="14 10"
              strokeWidth="2.5"
            />
          </svg>
          <span className="plantName">Star Food Udyog</span>
          <span className="locPin">
            <Icon name="pin" />
          </span>
          <span className="roadName">Kathal Road</span>
          <span className="landmark">
            <svg viewBox="0 0 44 36">
              <path d="M3 16 22 3l19 13H3Zm4 1v15h30V17M16 32V21h12v11M2 33h40M22 3V0" />
            </svg>
            Goshala
          </span>
        </a>
        <div className="mapNote">
          Landmark sketch · Not to scale <span>Silchar, Assam</span>
        </div>
      </div>
    </section>
  );
}
