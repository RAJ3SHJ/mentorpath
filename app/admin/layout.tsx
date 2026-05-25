"use client";

import { useEffect, Suspense } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../lib/auth-context";
import { signOut } from "firebase/auth";
import { auth } from "../../lib/firebase";

const NAV = [
  {
    section: "OVERVIEW",
    items: [{ label: "Dashboard", href: "/admin/dashboard", icon: "ti-layout-dashboard", tab: null }],
  },
  {
    section: "ACCOUNTS",
    items: [
      { label: "Mentors", href: "/admin/dashboard?tab=men", icon: "ti-users", tab: "men" },
      { label: "Learners", href: "/admin/dashboard?tab=lea", icon: "ti-school", tab: "lea" },
    ],
  },
  {
    section: "CONTENT",
    items: [
      { label: "Assessments", href: "/admin/dashboard?tab=ass", icon: "ti-clipboard-list", tab: "ass" },
      { label: "Vault", href: "/admin/dashboard?tab=vlt", icon: "ti-database", tab: "vlt" },
    ],
  },
];

function AdminLayoutInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!loading && (!user || user.role !== "admin")) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || !user || user.role !== "admin") {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}>
        <p style={{ fontSize: 13, color: "var(--g400)" }}>Loading…</p>
      </div>
    );
  }

  async function handleSignOut() {
    await signOut(auth);
    router.push("/login");
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--g100)" }}>
      {/* ── Sidebar ── */}
      <aside style={{ width: 220, minHeight: "100vh", background: "var(--navy)", display: "flex", flexDirection: "column", flexShrink: 0, position: "fixed", inset: "0 auto 0 0", zIndex: 30, overflow: "hidden" }}>
        {/* Glow */}
        <div style={{ position: "absolute", top: -100, right: -80, width: 220, height: 220, background: "radial-gradient(circle,rgba(244,185,66,.1),transparent 65%)", pointerEvents: "none" }} />

        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "20px 18px 16px", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
          <div style={{ width: 34, height: 34, background: "var(--gold)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 17, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 15.5, fontWeight: 700, color: "#fff", letterSpacing: -0.2 }}>MentorPath</div>
            <div style={{ fontSize: 9.5, fontWeight: 600, letterSpacing: "1.3px", textTransform: "uppercase", color: "var(--gold)", marginTop: 1 }}>Admin Portal</div>
          </div>
        </div>

        {/* Nav */}
        <nav style={{ flex: 1, padding: "14px 12px 0", overflowY: "auto", position: "relative", zIndex: 1 }}>
          {NAV.map(({ section, items }) => (
            <div key={section} style={{ marginBottom: 20 }}>
              <p style={{ fontSize: 9.5, fontWeight: 600, letterSpacing: "1.5px", textTransform: "uppercase", color: "rgba(255,255,255,.3)", padding: "0 8px", marginBottom: 4, marginTop: 16 }}
                className="[&:first-child]:mt-1"
              >
                {section}
              </p>
              {items.map(({ label, href, icon, tab }) => {
                const currentTab = searchParams.get("tab");
                const active = pathname === "/admin/dashboard" && (tab === null ? currentTab === null : currentTab === tab);
                return (
                  <Link
                    key={href}
                    href={href}
                    style={{
                      display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", borderRadius: 6, marginBottom: 1,
                      cursor: "pointer", fontSize: 13.5, fontWeight: active ? 600 : 450, transition: "all .16s",
                      background: active ? "var(--gold)" : "transparent",
                      color: active ? "var(--navy)" : "rgba(255,255,255,.6)",
                      textDecoration: "none",
                    }}
                  >
                    <i className={`ti ${icon}`} style={{ fontSize: 15 }} />
                    {label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div style={{ padding: "14px 16px", borderTop: "1px solid rgba(255,255,255,.07)", display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>AD</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 500, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Admin</div>
            <div style={{ fontSize: 10, color: "rgba(255,255,255,.38)" }}>Super Admin</div>
          </div>
          <button onClick={handleSignOut} title="Sign out" style={{ background: "none", border: "none", color: "rgba(255,255,255,.38)", cursor: "pointer", fontSize: 15, padding: 4 }}>
            <i className="ti ti-logout" />
          </button>
        </div>
      </aside>

      {/* ── Content ── */}
      <div style={{ marginLeft: 220, flex: 1, minHeight: "100vh" }}>{children}</div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}><p style={{ fontSize: 13, color: "var(--g400)" }}>Loading…</p></div>}>
      <AdminLayoutInner>{children}</AdminLayoutInner>
    </Suspense>
  );
}
