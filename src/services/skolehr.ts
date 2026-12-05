import { z } from "zod";
import { db } from "../lib/supabase";

export const skolehrOptions = z.object({
  classes: z.array(z.object({ id: z.string(), name: z.string() })),
  doctors: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      institution: z.string(),
      clinic: z.string().nullable(),
    }),
  ),
});
export const skolehrPreview = z.object({
  digest: z.string(),
  students: z.array(
    z.object({
      first_name: z.string(),
      last_name: z.string(),
      birth_date: z.string(),
    }),
  ),
});
export const skolehrResult = z.object({
  created: z.number(),
  linked: z.number(),
});

export async function skolehrRequest<T>(
  input: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T> {
  const { data, error } = await db().auth.getSession();
  if (error || !data.session) throw new Error("Prijavite se ponovno.");
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/skolehr-roster`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + data.session.access_token,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: JSON.stringify(input),
    },
  );
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      z.object({ error: z.string() }).safeParse(body).data?.error ??
        "Veza s e-Dnevnikom nije dostupna.",
    );
  return schema.parse(body);
}
