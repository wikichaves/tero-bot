"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { createUser } from "./actions";
import { ALL_ROLES, ROLE_LABEL } from "@/lib/roles";
import { LOCALES, LOCALE_LABELS } from "@/i18n/locales";
import type { Property } from "@/lib/types";

export function NewUserDialog({
  allProperties,
}: {
  allProperties: Pick<Property, "id" | "name" | "is_rental">[];
}) {
  const t = useTranslations("usersPage");
  const tLang = useTranslations("lang");
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  // WIK-242: el role se trackea en estado para mostrar/ocultar el
  // multi-select de propiedades (solo aplica a no-admin).
  const [role, setRole] = useState("gestor");
  const [selectedProps, setSelectedProps] = useState<Set<string>>(new Set());

  function toggleProp(id: string) {
    setSelectedProps((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    // WIK-242: las propiedades asignadas viajan como entries repetidas
    // `property_ids`. Solo para no-admin (admin = acceso global).
    if (role !== "admin") {
      for (const id of selectedProps) formData.append("property_ids", id);
    }
    startTransition(async () => {
      const result = await createUser(formData);
      if (result?.error) {
        toast.error(result.error);
        return;
      }
      toast.success(t("toast.created"));
      form.reset();
      setRole("gestor");
      setSelectedProps(new Set());
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>{t("newUser")}</DialogTrigger>
      <DialogContent mobileSheet className="sm:max-w-2xl">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{t("create.title")}</DialogTitle>
            <DialogDescription>{t("create.description")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            {/* WIK-242: orden — Nombre, Teléfono (2do), Email, Password, Rol. */}
            <div className="grid gap-2">
              <Label htmlFor="full_name">{t("fields.name")}</Label>
              <Input id="full_name" name="full_name" required autoFocus />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="whatsapp">{t("fields.phone")}</Label>
              <Input
                id="whatsapp"
                name="whatsapp"
                type="tel"
                required
                placeholder="+598 99 123 456"
              />
              <p className="text-xs text-muted-foreground">
                {t("fields.phoneHintCreate")}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="email">{t("fields.email")}</Label>
              <Input id="email" name="email" type="email" />
              <p className="text-xs text-muted-foreground">
                {t("fields.emailHint")}
              </p>
            </div>
            {/* WIK-310: el rol `guest` no se loguea (sin password usable);
                ocultamos el campo y el server sintetiza uno aleatorio. */}
            {role !== "guest" && role !== "proveedor" && (
              <div className="grid gap-2">
                <Label htmlFor="password">{t("fields.password")}{role === "agency" && t("fields.agencyPassword")}</Label>
                <Input
                  id="password"
                  name="password"
                  type="text"
                  minLength={role === "agency" ? 12 : 8}
                  required
                />
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="role">{t("fields.role")}</Label>
              <select
                id="role"
                name="role"
                required
                value={role}
                onChange={(e) => {
                  if (e.target.value === "agency" || role === "agency") setSelectedProps(new Set());
                  setRole(e.target.value);
                }}
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
              >
                {/* WIK-241/245: los labels salen de ROLE_LABEL
                    (`gestor`→"Manager", `mantenimiento`→"Staff"); el value
                    es el enum interno sin tocar. */}
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
              {role === "guest" && (
                <p className="text-xs text-muted-foreground">
                  Sólo bot de WhatsApp (comandos <em>ambientes</em> y{" "}
                  <em>ayuda</em>). No entra al dashboard ni necesita password.
                  Asignale las propiedades que puede consultar.
                </p>
              )}
            </div>
            {/* WIK-242: asignación de propiedades dentro del modal (antes era
                un dialog aparte). Solo para no-admin — admin = global. */}
            {role !== "admin" && (
              <div className="grid gap-2">
                <Label>{t("fields.properties")}</Label>
                <div className="grid gap-1.5">
                  {allProperties.filter(p => role !== "agency" || p.is_rental).map((p) => (
                    <label
                      key={p.id}
                      className="flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm hover:bg-muted/50"
                    >
                      <input
                        type="checkbox"
                        checked={selectedProps.has(p.id)}
                        onChange={() => toggleProp(p.id)}
                        className="h-4 w-4 accent-primary"
                      />
                      <span>{p.name}</span>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {role === "agency" ? t("fields.agencyHint") : t("fields.propertiesHint")}
                </p>
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="language">{tLang("label")}</Label>
              <select
                id="language"
                name="language"
                defaultValue="es"
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
              >
                {LOCALES.map((loc) => (
                  <option key={loc} value={loc}>
                    {LOCALE_LABELS[loc]}
                  </option>
                ))}
              </select>
            </div>
            {/* WIK-311: chat_id de Telegram (opcional al crear — normalmente
                se carga después, cuando la persona manda /start al bot). */}
            <div className="grid gap-2">
              <Label htmlFor="telegram_chat_id">{t("fields.telegramChatId")}</Label>
              <Input
                id="telegram_chat_id" disabled={role === "proveedor"}
                name="telegram_chat_id"
                inputMode="numeric"
                placeholder="8968616039"
              />
              <p className="text-xs text-muted-foreground">
                {t("fields.telegramChatIdHint")}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || (["agency", "proveedor"].includes(role) && !selectedProps.size)}>
              {pending ? t("create.submitting") : t("create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
