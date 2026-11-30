"use client";

import { useState } from "react";
import Image from "next/image";
import logoImg from "./assets/logo.png";

const NAV_ITEMS = ["Home", "About", "Explore", "Contact"] as const;

export default function Navbar() {
  const [active, setActive] = useState<string>("Home");
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="fixed top-5 sm:top-7 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,1280px)] pointer-events-none">
      <nav
        aria-label="Primary"
        className="relative flex items-center justify-between px-2 sm:px-4 h-16 sm:h-20"
      >
        {/* Left: Logo (untouched) */}
        <a
          href="#home"
          onClick={() => setActive("Home")}
          className="pointer-events-auto flex items-center shrink-0 focus:outline-none"
        >
          <Image
            src={logoImg}
            alt="EXCEL Logo"
            priority
            className="h-25 sm:h-20 w-auto object-contain select-none"
          />
        </a>

        {/* Center: Faceted Obsidian & Metallic Hairline Nav */}
        <div
          className="pointer-events-auto hidden md:flex items-center px-7 py-2.5 backdrop-blur-md"
          style={{
            clipPath:
              "polygon(12px 0%, calc(100% - 12px) 0%, 100% 50%, calc(100% - 12px) 100%, 12px 100%, 0% 50%)",
            background:
              "linear-gradient(90deg, rgba(10, 4, 14, 0.72) 0%, rgba(28, 10, 32, 0.58) 50%, rgba(10, 4, 14, 0.72) 100%)",
            boxShadow:
              "inset 0 1px 0 rgba(245, 165, 205, 0.25), inset 0 -1px 0 rgba(160, 110, 220, 0.18), 0 10px 30px rgba(0, 0, 0, 0.6)",
          }}
        >
          <ul className="flex items-center gap-2 lg:gap-4">
            {NAV_ITEMS.map((item, idx) => {
              const isActive = active === item;
              return (
                <li key={item} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setActive(item)}
                    className={`relative px-4 py-1 text-[11px] lg:text-xs uppercase tracking-[0.22em] transition-colors duration-200 cursor-pointer ${
                      isActive
                        ? "text-white font-medium"
                        : "text-white/55 hover:text-white/90"
                    }`}
                  >
                    {item}
                    {/* Sharp metallic rose-pink underline + center diamond glint for active item */}
                    {isActive && (
                      <span
                        aria-hidden
                        className="absolute left-2 right-2 -bottom-1 h-[1px]"
                        style={{
                          background:
                            "linear-gradient(90deg, transparent 0%, rgba(245, 140, 195, 0.95) 50%, transparent 100%)",
                          boxShadow: "0 0 8px rgba(240, 105, 175, 0.85)",
                        }}
                      />
                    )}
                  </button>
                  {idx < NAV_ITEMS.length - 1 && (
                    <span
                      aria-hidden
                      className="text-[8px] text-pink-200/30 select-none mx-1"
                    >
                      ◆
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Right: Minimal balance spacer on desktop / sharp toggle on mobile */}
        <div className="pointer-events-auto flex items-center justify-end w-11 sm:w-14">
          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="md:hidden w-9 h-9 flex flex-col items-center justify-center gap-1.5 border border-pink-200/20 bg-black/50 backdrop-blur-md cursor-pointer"
            style={{
              clipPath:
                "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
            }}
          >
            <span className="w-3.5 h-[1px] bg-pink-100/85" />
            <span className="w-2.5 h-[1px] bg-pink-200/70" />
          </button>
        </div>
      </nav>

      {/* Mobile dropdown */}
      {menuOpen && (
        <div
          className="pointer-events-auto md:hidden mt-2 mx-2 p-3 border border-pink-200/15 backdrop-blur-md flex flex-col gap-1"
          style={{
            background: "rgba(10, 4, 14, 0.88)",
            boxShadow: "0 14px 36px rgba(0, 0, 0, 0.75)",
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
                className={`w-full text-left px-4 py-2.5 text-xs uppercase tracking-[0.2em] transition-colors cursor-pointer ${
                  isActive
                    ? "text-white font-medium border-l-2 border-pink-300/80 bg-pink-500/10"
                    : "text-white/60 hover:text-white"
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
