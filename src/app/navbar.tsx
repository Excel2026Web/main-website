"use client";

import { useState } from "react";
import Image from "next/image";
import logoImg from "./assets/logo.png";

const NAV_ITEMS = ["Home", "About", "Explore", "Contact"] as const;

export default function Navbar() {
  const [active, setActive] = useState<string>("Home");
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header
      className="fixed top-7 sm:top-9 left-1/2 -translate-x-1/2 z-50 w-[min(95vw,1320px)]"
    >
      <nav
        aria-label="Primary"
        className="relative flex items-center justify-between px-5 sm:px-7 h-14 sm:h-16 rounded-full border border-white/15 backdrop-blur-md"
        style={{
          background:
            "linear-gradient(180deg, rgba(24, 12, 28, 0.52) 0%, rgba(10, 5, 14, 0.42) 100%)",
          boxShadow:
            "inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 8px 32px rgba(0, 0, 0, 0.45)",
        }}
      >
        {/* Left: Logo */}
        <a
          href="#home"
          onClick={() => setActive("Home")}
          className="flex items-center shrink-0 focus:outline-none"
        >
          <Image
            src={logoImg}
            alt="EXCEL Logo"
            priority
            className="h-11 sm:h-14 w-auto object-contain select-none"
          />
        </a>

        {/* Center: Navigation Links */}
        <ul className="hidden md:flex items-center gap-4 lg:gap-7 text-sm tracking-wide">
          {NAV_ITEMS.map((item) => {
            const isActive = active === item;
            return (
              <li key={item}>
                <button
                  type="button"
                  onClick={() => setActive(item)}
                  className={`px-5 py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                    isActive
                      ? "text-white font-medium"
                      : "text-white/70 hover:text-white"
                  }`}
                  style={
                    isActive
                      ? {
                          background:
                            "linear-gradient(180deg, rgba(235, 95, 160, 0.28) 0%, rgba(185, 55, 120, 0.20) 100%)",
                          border: "1px solid rgba(255, 155, 205, 0.65)",
                          boxShadow:
                            "0 0 18px rgba(235, 90, 155, 0.45), inset 0 0 10px rgba(255, 175, 215, 0.25)",
                        }
                      : { border: "1px solid transparent" }
                  }
                >
                  {item}
                </button>
              </li>
            );
          })}
        </ul>

        {/* Right: Circular Hamburger Button */}
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="w-9 h-9 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
        >
          <span className="w-4 h-[1.5px] bg-white/85 rounded-full" />
          <span className="w-4 h-[1.5px] bg-white/85 rounded-full" />
          <span className="w-4 h-[1.5px] bg-white/85 rounded-full" />
        </button>
      </nav>

      {/* Mobile dropdown */}
      {menuOpen && (
        <div
          className="md:hidden mt-2 p-2 rounded-2xl border border-white/15 backdrop-blur-md flex flex-col gap-1"
          style={{
            background: "rgba(14, 7, 18, 0.78)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
          }}
        >
          {NAV_ITEMS.map((item) => {
            const isActive = active === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setActive(item);
                  setMenuOpen(false);
                }}
                className={`w-full text-left px-4 py-2 rounded-xl text-sm transition-all cursor-pointer ${
                  isActive
                    ? "text-white font-medium bg-pink-500/20 border border-pink-300/40"
                    : "text-white/75 hover:text-white hover:bg-white/5"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
