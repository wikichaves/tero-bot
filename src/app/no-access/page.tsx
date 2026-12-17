import { getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { Button } from "@/components/ui/button";

export default async function NoAccessPage() {
  await requireUser();
  const t = await getTranslations("noAccess");
  return (
    <main className="m-auto space-y-5 p-6 text-center">
      <h1 className="text-xl">{t("message")}</h1>
      <form action={signOut}>
        <Button type="submit" variant="outline">{t("signOut")}</Button>
      </form>
    </main>
  );
}
