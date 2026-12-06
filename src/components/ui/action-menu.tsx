"use client";

import { faEllipsisVertical } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

export type ActionMenuItem = {
  label: string;
  tone?: "danger";
} & ({ href: string } | { onSelect: () => void });

/**
 * A "more actions" button that opens a short list of links or actions. It
 * closes on Escape, Tab, a choice, or a click elsewhere, and the arrow keys
 * move between items.
 */
export function ActionMenu({
  className,
  items,
  label,
}: {
  className?: string;
  items: ActionMenuItem[];
  /** The button's accessible name, such as "More actions for image 2". */
  label: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const menuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );

  useEffect(() => {
    if (!isOpen) return;
    menuItems()[0]?.focus();
    const closeOnOutside = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [isOpen]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    const elements = menuItems();
    const index = elements.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) =>
      elements[(next + elements.length) % elements.length]?.focus();
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(elements.length - 1);
    else if (event.key === "Escape") {
      setIsOpen(false);
      buttonRef.current?.focus();
    } else {
      if (event.key === "Tab") setIsOpen(false);
      return;
    }
    event.preventDefault();
  };

  return (
    <div
      className={className ? `action-menu ${className}` : "action-menu"}
      ref={wrapperRef}
    >
      <button
        aria-controls={menuId}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={label}
        className="button-secondary button-icon"
        onClick={() => setIsOpen((open) => !open)}
        ref={buttonRef}
        title="More actions"
        type="button"
      >
        <FontAwesomeIcon icon={faEllipsisVertical} />
      </button>
      <ul
        aria-label={label}
        className="action-menu__list"
        hidden={!isOpen}
        id={menuId}
        onKeyDown={onMenuKeyDown}
        ref={menuRef}
        role="menu"
      >
        {items.map((item) => {
          const itemClass =
            item.tone === "danger"
              ? "action-menu__item action-menu__item--danger"
              : "action-menu__item";
          return (
            <li key={item.label} role="none">
              {"href" in item ? (
                <Link
                  className={itemClass}
                  href={item.href}
                  onClick={() => setIsOpen(false)}
                  role="menuitem"
                  tabIndex={-1}
                >
                  {item.label}
                </Link>
              ) : (
                <button
                  className={itemClass}
                  onClick={() => {
                    setIsOpen(false);
                    item.onSelect();
                  }}
                  role="menuitem"
                  tabIndex={-1}
                  type="button"
                >
                  {item.label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
