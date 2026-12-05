import { createClient } from "npm:@supabase/supabase-js@2.117.1";
import { z } from "npm:zod@4.6.5";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

const classId = z.string().trim().min(1).max(200);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("options") }),
  z.object({
    action: z.literal("preview"),
    class_id: classId,
    doctor_id: z.uuid(),
  }),
  z.object({
    action: z.literal("import"),
    class_id: classId,
    doctor_id: z.uuid(),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
const doctorSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  institution: z.string(),
  clinic: z.string().nullable(),
});
const rosterSchema = z.object({
  students: z
    .array(
      z.object({
        id: z.uuid(),
        first_name: z.string().trim().min(1).max(100),
        last_name: z.string().trim().min(1).max(100),
        birth_date: z.iso.date(),
      }),
    )
    .min(1)
    .max(200),
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (request.method !== "POST")
    return json({ error: "Metoda nije dostupna." }, 405);

  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer "))
      return json({ error: "Prijavite se ponovno." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const identity = await caller.auth.getUser();
    if (identity.error || !identity.data.user)
      return json({ error: "Prijavite se ponovno." }, 401);

    const institution = Deno.env.get("SKOLEHR_IMPORT_INSTITUTION_ID");
    const token = Deno.env.get("SKOLEHR_ROSTER_TOKEN");
    if (!z.uuid().safeParse(institution).success || !token || token.length < 32)
      return json({ error: "Veza s e-Dnevnikom još nije konfigurirana." }, 503);

    const input = requestSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!input.success) return json({ error: "Neispravan zahtjev." }, 400);

    const { data: rawDoctors, error } = await caller.rpc(
      "skolehr_import_doctors",
      {
        target_institution: institution,
      },
    );
    if (error)
      return json(
        { error: "Provjerite konfiguraciju povezivanja i ovlasti ustanove." },
        503,
      );
    const doctors = z.array(doctorSchema).parse(rawDoctors);
    if (!doctors.length)
      return json(
        {
          error:
            "U povezanoj ustanovi nema dostupnog liječnika školske medicine ili nemate ovlast za prijenos.",
        },
        403,
      );

    const query = input.data;
    const source = new URL(
      "https://ednevnik.skolehr.xyz/api/integrations/e-zdravstvo/roster",
    );
    if (query.action !== "options") {
      const doctorId = query.doctor_id;
      if (!doctors.some((doctor) => doctor.id === doctorId))
        return json({ error: "Odabrani liječnik nije dostupan." }, 403);
      source.searchParams.set("class_id", query.class_id);
    }
    const response = await fetch(source, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok)
      return json(
        {
          error:
            "e-Dnevnik nije vratio popis. Provjerite vezu ili osvježite odabir razreda.",
        },
        502,
      );
    const sourceData: unknown = await response.json();
    if (query.action === "options") {
      const classes = z
        .object({
          classes: z.array(z.object({ id: classId, name: z.string() })),
        })
        .parse(sourceData).classes;
      return json({ doctors, classes });
    }
    const roster = rosterSchema.safeParse(sourceData);
    if (!roster.success)
      return json(
        { error: "Popis je prazan ili sadrži nepotpune podatke u e-Matici." },
        422,
      );
    const students = roster.data.students;
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify([query.class_id, query.doctor_id, students]),
      ),
    );
    const digest = Array.from(new Uint8Array(bytes), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (query.action === "preview")
      return json({
        digest,
        students: students.map(({ first_name, last_name, birth_date }) => ({
          first_name,
          last_name,
          birth_date,
        })),
      });
    if (query.digest !== digest)
      return json(
        { error: "Popis učenika se promijenio. Ponovno otvorite pregled." },
        409,
      );

    const service = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const result = await service.rpc("import_skolehr_students", {
      actor_id: identity.data.user.id,
      target_institution: institution,
      doctor_id: query.doctor_id,
      students,
    });
    if (result.error) {
      const message = /^Učenik \d+: /.test(result.error.message)
        ? result.error.message
        : result.error.code === "42501"
          ? "Odabrani liječnik više nije dostupan."
          : "Prijenos nije uspio.";
      return json(
        { error: message },
        result.error.code === "42501" ? 403 : 422,
      );
    }
    return json(result.data);
  } catch {
    return json({ error: "Veza s e-Dnevnikom nije dostupna." }, 502);
  }
});
