import { expect, test } from "@playwright/test";

test("laboratory referral retains selections across catalog searches", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let issued: unknown;
  const catalog = [
    { list_id: "2.2.30", code: "28090-10", name: "K - KKS", description: "" },
    {
      list_id: "2.2.30",
      code: "21310-10",
      name: "S - Glukoza",
      description: "",
    },
  ];
  await page.route("**/src/lib/supabase.ts*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export const supabase=null;export const configured=false;
        export function db(){ return {rpc:async(name,args)=>(await fetch('/__lab_referral_fixture',{method:'POST',body:JSON.stringify({name,args})})).json()}; }`,
    }),
  );
  await page.route("**/__lab_referral_fixture", async (route) => {
    const { name, args } = route.request().postDataJSON();
    let data;
    if (name === "clinical_context")
      data = { doctors: [], allergies: [], diagnoses: [], medications: [] };
    else if (name === "search_diagnosis_codes") data = [];
    else if (name === "search_medical_codes") {
      expect(args.catalog_id).toBe("2.2.30");
      data = catalog.filter((entry) =>
        (entry.code + entry.name).includes(args.search_term),
      );
    } else if (name === "issue_document") {
      issued = args;
      data = "60000000-0000-4000-8000-000000008002";
    } else throw Error("Unexpected fixture RPC " + name);
    await route.fulfill({ json: { data, error: null } });
  });

  await page.goto("/e2e/fixtures/prescription.html?laboratory");
  await page.getByLabel("Razlog upućivanja").fill("Testni razlog");
  const review = page.getByRole("button", {
    name: "Pregledaj prije izdavanja",
  });
  await review.click();
  await expect(
    page.getByText("Odaberite barem jednu laboratorijsku pretragu."),
  ).toBeVisible();

  const search = page.getByRole("searchbox", {
    name: "Traži laboratorijske pretrage",
  });
  await search.fill("KKS");
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("checkbox", { name: /28090-10/ }).check();
  await search.fill("21310-10");
  await page.getByRole("checkbox", { name: /21310-10/ }).check();
  await expect(
    page.getByRole("heading", { name: "Odabrane pretrage (2)" }),
  ).toBeVisible();
  await review.click();
  await expect(page.locator(".confirm-box")).toContainText(
    "28090-10 · K - KKS",
  );
  await expect(page.locator(".confirm-box")).toContainText(
    "21310-10 · S - Glukoza",
  );
  await page.getByRole("button", { name: "Potvrdi izdavanje" }).click();
  await expect(page.getByText("Uputnica izdana")).toBeVisible();
  expect(issued).toMatchObject({
    document_kind: "REFERRAL",
    data: {
      referral_type: "LABORATORY",
      laboratory_test_codes: ["28090-10", "21310-10"],
    },
  });
});
