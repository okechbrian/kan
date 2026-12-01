"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ownerContext, permissionContext } from "../../lib/dashboard/access";
import type { Permission } from "../../lib/platform/access";
import { getCurrentUser } from "../../lib/session";

const AUTH_ROUTES = new Set(["/app/sign-in", "/app/signup", "/app/forgot-password", "/app/reset-password"]);
const ACCOUNT_ROUTES = new Set(["/app/business/create", "/app/business/branch", "/app/business/pair", "/app/billing", "/app/workspace", "/app/shops"]);

export function OwnerBoundary({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [access, setAccess] = useState<{ path: string; key: string } | null>(null);
  const [checked, setChecked] = useState("");
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        if (ACCOUNT_ROUTES.has(path)) {
          const current=await getCurrentUser();
          if (active) {setAccess(!current||current.role==="owner"?{path,key:"cloud-owner"}:null);setChecked(path);}
          return;
        }
        const permission: Permission | undefined = ({"/app/warehouse":"manage_stock","/app/products":"manage_products","/app/customers":"manage_customers","/app/reports":"view_reports"} as Record<string,Permission>)[path];
        const actor = permission ? await permissionContext(permission) : await ownerContext();
        if (active) setAccess({ path, key: `${actor.userId}:${actor.shopId}` });
      } catch { if (active) setAccess(null); }
      if (active) setChecked(path);
    }
    void check();
    window.addEventListener("storage", check);
    window.addEventListener("kan-session", check);
    window.addEventListener("focus", check);
    return () => { active = false; window.removeEventListener("storage", check); window.removeEventListener("kan-session", check); window.removeEventListener("focus", check); };
  }, [path]);
  if (AUTH_ROUTES.has(path)) return <>{children}</>;
  if (checked !== path) return <p>Checking owner access…</p>;
  if (!access || access.path !== path) return <div className="card space-y-3"><h1 className="text-xl font-bold">Owner access required</h1><p>Unlock this shop’s till with your owner PIN to view or change its books. Attendants can keep selling from the till.</p><Link href="/pin" className="btn-primary">Unlock till</Link><Link href="/setup" className="btn-secondary">Set up this device</Link></div>;
  return <div key={access.key}>{children}</div>;
}
