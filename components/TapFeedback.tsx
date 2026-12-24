"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// Feedback inmediato (0 ms) al tocar cualquier enlace o botón de formulario en toda la app:
// muestra una barra superior animada y un spinner en el botón pulsado mientras responde el servidor.
export default function TapFeedback() {
  const pathname = usePathname();
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clear = () => {
    setLoading(false);
    clearTimeout(timer.current);
    document.querySelectorAll(".is-busy").forEach((el) => el.classList.remove("is-busy"));
  };

  useEffect(() => {
    clear();
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const startBar = () => {
      setLoading(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(clear, 15_000);
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:")) return;
      let url: URL;
      try {
        url = new URL(anchor.href, location.href);
      } catch {
        return;
      }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;

      // Descarga de archivos (CSV/Excel): spinner breve en el botón sin dejar la barra fija.
      if (url.pathname.startsWith("/api/")) {
        if (anchor.classList.contains("btn")) {
          anchor.classList.add("is-busy");
          setTimeout(() => anchor.classList.remove("is-busy"), 1600);
        }
        return;
      }

      if (anchor.classList.contains("btn") || anchor.classList.contains("link")) {
        anchor.classList.add("is-busy");
      }
      startBar();
    };

    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      const form = e.target as HTMLFormElement | null;
      const btn = (e.submitter as HTMLElement | null) ?? form?.querySelector?.("button:not([type='button']), input[type='submit']");
      if (btn) btn.classList.add("is-busy");
      startBar();
    };

    const onPageShow = () => clear();

    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onPageShow);
      clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return loading ? <div className="nav-progress" aria-hidden="true" /> : null;
}
