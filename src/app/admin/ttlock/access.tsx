"use client";
import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmedRecipient, whatsappChat } from "@/lib/ttlock/share";
import { createAndNotify, manage } from "./actions";

type Row = {
  name: string;
  code: number;
  profile?: string;
  period: string;
  status: string;
  readable: boolean;
};
type Group = { side: string; rows: Row[] | null };
type Person = { id: string; name: string; phone: string | null };

export function Access({
  people,
  groups,
  initial,
}: {
  people: Person[];
  groups: Group[];
  initial?: string;
}) {
  const t = useTranslations("adminPage.cards.ttlock");
  const router = useRouter();
  const [profile, setProfile] = useState(
    people.find((p) => p.id === initial)?.id || "",
  );
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState("");
  const [shown, show] = useState<{key: string; pin: string} | null>(null);
  const [share, setShare] = useState<{
    profile: string; phone: string; side: string; pin: string; expires: number;
  } | null>(null);
  useEffect(() => {
    if (!share) return;
    const timer = setTimeout(() => setShare(null), Math.max(0, share.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [share]);
  const [notify, setNotify] = useState(false);
  const phone = people.find(p => p.id === profile)?.phone;
  const [side, setSide] = useState("both");
  const [permanent, setPermanent] = useState(false);
  const [pin, setPin] = useState("");
  const [edit, setEdit] = useState("");
  const [replacement, setReplacement] = useState("");
  const label = (s: string) =>
    t(s === "Adentro" ? "inside" : s === "Afuera" ? "outside" : "both");
  const person = (id?: string) =>
    people.find((p) => p.id === id)?.name || t("guest");
  useEffect(() => {
    if (!shown) return;
    const timeout = setTimeout(() => show(null), 15000);
    return () => clearTimeout(timeout);
  }, [shown]);
  function perform(
    action: string,
    target: string,
    row?: Row,
    extra: Record<string, unknown> = {},
  ) {
    const who =
      action === "link" || action === "create"
        ? profile || undefined
        : row?.profile;
    const sendTo = action === "create" && notify && phone ? phone : null;
    const subject = row?.name || String(extra.name || person(who));
    if (
      action !== "reveal" &&
      !window.confirm(
        [
          t(action),
          subject,
          sendTo ? t("notifyConfirm", {phone: sendTo}) : "",
          label(target),
          who ? person(who) : "",
          t(["link", "unlink"].includes(action) ? "local" : "physical"),
        ]
          .filter(Boolean)
          .join("\n"),
      )
    )
      return;
    setShare(null);
    show(null);
    setNotice("");
    start(async () => {
      if (sendTo && who) {
        setNotify(false);
        try {
          const result = await createAndNotify({action, side: target, profile: who, phone: sendTo, ...extra});
          setNotice(t(result.status));
          if (result.status === "manualShare" && typeof extra.pin === "string") {
            setShare({ profile: who, phone: result.recipient.phone, side: target, pin: extra.pin,
              expires: Math.min(Date.now() + 60000, result.recipient.until ?? Infinity) });
          }
        } catch {
          setNotice(t("uncertain"));
        }
        setPin("");
        router.refresh();
        return;
      }
      const messages: string[] = [];
      const verified: Parameters<typeof confirmedRecipient>[1] = [];
      for (const group of groups.filter(
        (g) => target === "both" || g.side === target,
      )) {
        try {
          const result = await manage({
            action,
            side: group.side,
            profile: who,
            code: row?.code,
            ...extra,
          });
          if (result.pin) {
            show({ key: group.side + row?.code, pin: result.pin });
            return;
          }
          messages.push(label(group.side) + " · " + t(result.status));
          if (result.status !== "verified") break;
          verified.push({ side: group.side, recipient: result.recipient });
        } catch {
          messages.push(label(group.side) + " · " + t("uncertain"));
          break;
        }
      }
      const recipient = confirmedRecipient(target, verified);
      if (action === "create" && who && recipient && typeof extra.pin === "string") {
        setShare({ profile: who, phone: recipient.phone, side: target, pin: extra.pin,
          expires: Math.min(Date.now() + 60000, recipient.until ?? Infinity) });
      }
      setNotice(messages.join(" / "));
      setEdit("");
      setPin("");
      setReplacement("");
      router.refresh();
    });
  }
  return (
    <fieldset disabled={pending} className="min-w-0 space-y-4">
      <h2 className="text-2xl">{t("codes")}</h2>
      <label className="block text-sm">
        {t("person")}
        <select
          className="mt-1 block w-full rounded-lg border bg-card p-2"
          value={profile}
          onChange={(e) => {
            setShare(null);
            setNotify(false);
            setProfile(e.target.value);
            setPermanent(false);
            show(null);
            setEdit("");
            setNotice("");
            setPin("");
            setReplacement("");
          }}
        >
          <option value="">{t("guest")}</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer font-medium">{t("create")}</summary>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onChange={() => setShare(null)}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            perform("create", side, undefined, {
              pin,
              permanent,
              name: profile ? undefined : f.get("guest"),
              range: permanent
                ? undefined
                : { start: f.get("start"), end: f.get("end") },
            });
          }}
        >
          {!profile && (
            <label>
              {t("name")}
              <Input name="guest" required maxLength={40} />
            </label>
          )}
          <label>
            {t("module")}
            <select
              value={side}
              onChange={(e) => setSide(e.target.value)}
              className="block w-full rounded-lg border bg-card p-2"
            >
              {["both", ...groups.map((g) => g.side)].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("pin")}
            <Input
              autoComplete="off"
              inputMode="numeric"
              required
              pattern="[0-9]{4,9}"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            className="self-end"
            onClick={() => {
              setShare(null);
              setPin(
                Array.from(crypto.getRandomValues(new Uint32Array(6)), (v) =>
                  String(1 + (v % 9)),
                ).join(""),
              );
            }}
          >
            {t("generate")}
          </Button>
          {profile && (
            <label className="sm:col-span-2">
              <input
                type="checkbox"
                checked={permanent}
                onChange={(e) => setPermanent(e.target.checked)}
              />{" "}
              {t("permanent")}
            </label>
          )}
          {!permanent &&
            ["start", "end"].map((k) => (
              <label key={k}>
                {t(k)}
                <Input type="datetime-local" name={k} required />
              </label>
            ))}
          {phone && /^\+[1-9]\d{7,14}$/.test(phone) && (
            <label className="sm:col-span-2">
              <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />{" "}
              {t("notifyFirst")}
            </label>
          )}
          <Button
            type="submit"
            disabled={groups.some(
              (g) => (side === "both" || side === g.side) && !g.rows,
            )}
          >
            {t("create")}
          </Button>
        </form>
        {share && share.profile === profile && share.side === side && (
          <Button
            type="button"
            className="mt-3 w-full"
            onClick={async () => {
              if (!window.confirm(t("shareConfirm", {
                name: person(share.profile), phone: share.phone, side: label(share.side),
              }))) return;
              if (Date.now() >= share.expires) {
                setShare(null);
                setNotice(t("blocked"));
                return;
              }
              try {
                await navigator.clipboard.writeText(t("shareText", {
                  side: label(share.side), pin: share.pin,
                }));
                setShare(null);
                setNotice(t("shareCopied"));
                window.location.assign(whatsappChat(share.phone));
              } catch {
                setNotice(t("copyError"));
              }
            }}
          >
            {t("shareButton")}
          </Button>
        )}
      </details>
      <p
        role="status"
        className="sticky top-2 z-10 rounded-lg bg-card font-medium"
      >
        {pending ? t("working") : notice}
      </p>
      {groups.map((group) => (
        <section key={group.side} className="space-y-2">
          <h3 className="text-xl">{label(group.side)}</h3>
          {!group.rows
            ? t("error")
            : !group.rows.length
              ? t("empty")
              : group.rows.map((row) => {
                  const key = group.side + row.code;
                  const run = (a: string) => perform(a, group.side, row);
                  return (
                    <article
                      key={key}
                      className="space-y-2 rounded-xl border bg-card p-4 text-sm"
                    >
                      <strong>
                        {row.name} ·{" "}
                        {row.profile ? person(row.profile) : t("unlinked")}
                      </strong>
                      <p className="text-muted-foreground">
                        {row.period} · {t(row.status)}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <code>{shown?.key === key ? shown.pin : "••••••"}</code>
                        {shown?.key === key ? (
                          <>
                            <Button
                              variant="outline"
                              onClick={() => show(null)}
                            >
                              {t("hide")}
                            </Button>
                            <Button
                              variant="outline"
                              onClick={() =>
                                navigator.clipboard.writeText(shown.pin).then(
                                  () => setNotice(t("copied")),
                                  () => setNotice(t("copyError")),
                                )
                              }
                            >
                              {t("copy")}
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="outline"
                            disabled={!row.readable}
                            onClick={() => run("reveal")}
                          >
                            {t("reveal")}
                          </Button>
                        )}
                        {row.profile ? (
                          <Button
                            variant="outline"
                            onClick={() => run("unlink")}
                          >
                            {t("unlink")}
                          </Button>
                        ) : (
                          profile && (
                            <Button onClick={() => run("link")}>
                              {t("link")} · {person(profile)}
                            </Button>
                          )
                        )}
                        <Button
                          variant="outline"
                          onClick={() => {
                            setEdit(edit === key ? "" : key);
                            setReplacement("");
                          }}
                        >
                          {t("change")}
                        </Button>
                        <Button
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => run("remove")}
                        >
                          {t("remove")}
                        </Button>
                      </div>
                      {edit === key && (
                        <form
                          className="flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            perform("change", group.side, row, {
                              pin: replacement,
                            });
                          }}
                        >
                          <Input
                            aria-label={t("pin")}
                            placeholder={t("pin")}
                            required
                            autoComplete="off"
                            inputMode="numeric"
                            pattern="[0-9]{4,9}"
                            value={replacement}
                            onChange={(e) => setReplacement(e.target.value)}
                          />
                          <Button type="submit">{t("change")}</Button>
                        </form>
                      )}
                    </article>
                  );
                })}
        </section>
      ))}
    </fieldset>
  );
}
