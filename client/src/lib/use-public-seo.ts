import { useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { publicOrigin, publicPages, publicPath } from "@shared/public-seo";

export function usePublicSeo() {
  const [location] = useLocation();
  const { i18n } = useTranslation();
  const path = publicPath(location);
  const language = i18n.language.startsWith("fr") ? "fr" : "en";

  useLayoutEffect(() => {
    if (!path || window.location.hostname.startsWith("superadmin.")) return;
    const [title, description] = publicPages[path][language];
    const url = publicOrigin + path;
    document.title = title;
    const tags = [
      ["meta", "name", "description", "content", description],
      ["link", "rel", "canonical", "href", url],
      ["meta", "property", "og:title", "content", title],
      ["meta", "property", "og:description", "content", description],
      ["meta", "property", "og:url", "content", url],
      ["meta", "property", "og:type", "content", "website"],
    ];
    for (const [tag, attr, name, target, value] of tags) {
      const node = document.head.querySelector(`${tag}[${attr}="${name}"]`) || document.createElement(tag);
      node.setAttribute(attr, name);
      node.setAttribute(target, value);
      node.setAttribute("data-public-seo", "");
      if (!node.isConnected) document.head.append(node);
    }
    return () => {
      document.head.querySelectorAll("[data-public-seo]:not(title)").forEach(node => node.remove());
      if (document.title === title) document.title = "XpressPro";
    };
  }, [path, language]);
}
