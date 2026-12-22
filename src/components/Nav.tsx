"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Text tabs, as in the mockup. Pantry search and title search are different
 * questions -- "what can I cook?" versus "where is that recipe?" -- so the
 * nav input answers the second and Pantry gets its own tab for the first.
 */
const LINKS = [
  { href: "/", label: "Recipes" },
  { href: "/pantry", label: "Pantry" },
  { href: "/lists", label: "Lists" },
  { href: "/plan", label: "Plan" },
  { href: "/diary", label: "Diary" },
  { href: "/staples", label: "Staples" },
  { href: "/ingredients", label: "Ingredients" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className={cn(
        "z-50 border-b border-(--color-border) bg-(--color-surface)",
        // Not pinned on a phone, where the wrapped links would cover a fifth of
        // the screen for the whole length of a recipe.
        "sm:sticky sm:top-0 lg:h-(--nav-h)",
      )}
    >
      {/* Wraps onto more lines until the links, search and button fit on one,
          rather than scrolling the page sideways. */}
      <div className="shell flex flex-wrap items-center gap-x-5 gap-y-2 py-2.5 lg:h-full lg:flex-nowrap lg:py-0">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 font-serif text-[22px] leading-none font-bold tracking-[-0.015em] text-(--color-accent) italic"
        >
          <Image
            src="/logo-64.png"
            alt=""
            width={28}
            height={28}
            priority
            className="h-7 w-7"
          />
          Mangia
        </Link>

        <ul className="flex flex-wrap items-center gap-0.5 lg:flex-nowrap max-lg:order-last max-lg:-mx-2.5 max-lg:w-full">
          {LINKS.map(({ href, label }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "block rounded-[7px] px-2.5 py-[7px] text-sm lg:px-1.5 xl:px-3.5 font-medium transition-colors",
                    active
                      ? "bg-(--color-accent-soft) font-semibold text-(--color-accent)"
                      : "text-(--color-ink-2) hover:bg-(--color-accent-soft) hover:text-(--color-ink)",
                  )}
                >
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="ml-auto flex items-center gap-2.5 max-sm:w-full">
          <NavSearch />

          <Link
            href="/recipes/new"
            className="shrink-0 rounded-[7px] bg-(--color-accent) px-4.5 py-2 text-[13px] font-semibold tracking-[0.01em] whitespace-nowrap text-(--color-accent-ink) transition-colors hover:bg-(--color-accent-h)"
          >
            + Add Recipe
          </Link>
        </div>
      </div>
    </nav>
  );
}

/**
 * Only the prefill reads the URL query, so it lives behind its own Suspense
 * boundary -- otherwise `useSearchParams` opts the whole nav, and with it
 * every prerendered page, out of static rendering.
 */
function NavSearchInput() {
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();

  return (
    <>
      {/* Navigating rather than submitting keeps the field usable as a
          client component without a full page reload. */}
      <form
        role="search"
        className="max-sm:flex-1"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("q");
          const query = typeof value === "string" ? value.trim() : "";
          if (query !== "")
            router.push(`/search?q=${encodeURIComponent(query)}`);
        }}
      >
        <input
          type="search"
          name="q"
          aria-label="Search recipes"
          placeholder="Search recipes…"
          defaultValue={pathname === "/search" ? (params.get("q") ?? "") : ""}
          className={cn(
            "w-full rounded-[7px] border border-(--color-border) bg-(--color-bg) px-3.5 py-[7px] text-sm sm:w-[13.125rem] lg:w-40 xl:w-[13.125rem]",
            "text-(--color-ink) placeholder:text-(--color-ink-2)",
            "transition-[border-color,box-shadow] outline-none",
            "focus:border-(--color-accent) focus:ring-[3px] focus:ring-(--color-accent-soft)",
          )}
        />
      </form>
    </>
  );
}

function NavSearch() {
  return (
    <Suspense
      fallback={<div className="h-[35px] max-sm:flex-1 sm:w-[13.125rem] lg:w-40 xl:w-[13.125rem]" />}
    >
      <NavSearchInput />
    </Suspense>
  );
}
