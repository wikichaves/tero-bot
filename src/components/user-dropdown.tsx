"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { User as UserIcon, ChevronDown, LogOut, Pencil } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Profile } from "@/lib/types";
import { EditProfileDialog } from "./edit-profile-dialog";

/**
 * User dropdown del header (WIK-112). Reemplaza el span con email
 * suelto + botón "Salir" por un agrupamiento con:
 *   - Trigger: nombre del user (o email si no tiene nombre) + chevron
 *   - Items: email · phone · botón Editar · botón Salir
 *
 * El display name es `full_name` con fallback al primer segmento del
 * email para que el header siempre tenga algo legible.
 */
export function UserDropdown({ profile }: { profile: Profile }) {
  const t = useTranslations("user");
  const [editOpen, setEditOpen] = useState(false);

  const displayName =
    profile.full_name?.trim() ||
    profile.email.split("@")[0] ||
    t("displayFallback");

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              aria-label={displayName}
              variant="outline"
              size="sm"
              className="h-9 gap-1 rounded-md border-border/70 bg-background px-2 text-sm font-medium shadow-none sm:gap-2 sm:px-3"
            />
          }
        >
          <UserIcon className="h-4 w-4" />
          <span className="hidden sm:inline">{displayName}</span>
          <ChevronDown className="hidden h-4 w-4 opacity-60 sm:block" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <div className="px-2 py-1.5">
            <p className="text-sm font-medium">{displayName}</p>
            <p className="text-xs text-muted-foreground break-all">
              {profile.email}
            </p>
            {profile.whatsapp && (
              <p className="text-xs text-muted-foreground tabular-nums">
                {profile.whatsapp}
              </p>
            )}
          </div>
          <DropdownMenuSeparator />
          {profile.role !== "agency" && <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <Pencil className="mr-2 h-4 w-4" />
            {t("edit")}
          </DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => { void signOut(); }}>
            <LogOut className="h-4 w-4" />
            {t("signOut")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {editOpen && (
        <EditProfileDialog
          profile={profile}
          open={editOpen}
          onOpenChange={setEditOpen}
        />
      )}
    </>
  );
}
