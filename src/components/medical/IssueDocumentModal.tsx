import { LaboratoryReferralTests } from "./LaboratoryReferralTests";
import type { MedicalCode } from "../../services/medicalCodes";
import { MedicationPicker } from "./MedicationPicker";
import type { PrescriptionMedication } from "../../services/medicalCodes";
import { DiagnosisPicker } from "./DiagnosisPicker";
import { ReferenceCodeField } from "./ReferenceCodeField";
import { referralCategories } from "../../services/medicalCodes";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useResource } from "../../hooks/useResource";
import { getContext } from "../../services/clinical";
import { issueDocument, getExcuseContext } from "../../services/documents";
import { Field, values } from "../ui/Fields";
import { Modal } from "../ui/Modal";
import { ErrorMessage } from "../ui/Feedback";
import type { PatientChart } from "../../types/clinical";
import type { DocumentKind } from "../../types/documents";
import type { Json } from "../../lib/database.types";
import { kindLabels } from "../../types/documents";
import { dateLabel, readableError, today } from "../../utils/format";
export const referralTypes: Record<string, string> = {
  SPECIALIST: "Specijalistički pregled",
  LABORATORY: "Laboratorij",
  DIAGNOSTICS: "Dijagnostika",
  HOSPITAL: "Bolničko liječenje",
  FOLLOW_UP: "Kontrolni pregled",
  PHYSICAL_THERAPY: "Fizikalna terapija",
  OTHER: "Ostalo",
};
export function IssueDocumentModal({
  kind,
  laboratoryReferral = false,
  chart,
  onClose,
  onSaved,
}: {
  kind: DocumentKind;
  laboratoryReferral?: boolean;
  chart: PatientChart;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selectedMedications, setSelectedMedications] = useState<
    Record<number, PrescriptionMedication | undefined>
  >({});
  const [selectedDiagnosis, setSelectedDiagnosis] = useState("");
  const [laboratoryTests, setLaboratoryTests] = useState<MedicalCode[]>([]);
  const context = useResource(getContext, "issue-context");
  const excuse = useResource(
    async () =>
      kind === "SCHOOL_EXCUSE" ? getExcuseContext(chart.patient.id) : null,
    kind + chart.patient.id,
  );
  const [items, setItems] = useState([0]),
    [next, setNext] = useState(1),
    [draft, setDraft] = useState<{ data: Json; summary: string[] } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const expiry = new Date(
    Date.now() +
      (kind === "PRESCRIPTION" ? 30 : kind === "REFERRAL" ? 90 : 365) *
        86400000,
  )
    .toISOString()
    .slice(0, 10);
  function review(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const data = values(e.currentTarget);
    if (laboratoryReferral) {
      if (!laboratoryTests.length) {
        setError("Odaberite barem jednu laboratorijsku pretragu.");
        return;
      }
      data.referral_type = "LABORATORY";
      data.specialty = "Laboratorij";
    } else if (kind === "REFERRAL")
      data.referral_type = referralCategories[data.referral_code];
    const summary = [
      `${chart.patient.first_name} ${chart.patient.last_name}`,
      `Vrijedi do: ${dateLabel(data.expires_on)}`,
    ];
    if (kind === "PRESCRIPTION") {
      const lines = items.map((i) => ({
        medication_id: data["medication_" + i],
        dosage: data["dosage_" + i],
        quantity: Number(data["quantity_" + i]),
        route: data["route_" + i],
        duration: data["duration_" + i],
        notes: data["notes_" + i],
      }));
      summary.push(
        ...lines.map(
          (l, index) =>
            `${selectedMedications[items[index]]?.name} · ${selectedMedications[items[index]]?.packaging}: ${l.dosage}; količina ${l.quantity}; ${l.route}; ${l.duration}`,
        ),
      );
      setDraft({
        data: {
          expires_on: data.expires_on,
          encounter_id: data.encounter_id,
          items: lines,
        },
        summary,
      });
    } else {
      if (kind === "SCHOOL_EXCUSE") {
        if (data.print_diagnosis === "true" && !data.diagnosis_id) {
          setError("Odaberite šifru bolesti ili isključite njezin ispis.");
          return;
        }
        if (data.date_to < data.date_from) {
          setError("Datum završetka mora biti nakon datuma početka.");
          return;
        }
        summary.push(
          `Izostanak: ${dateLabel(data.date_from)} – ${dateLabel(data.date_to)}`,
          `Vrsta: ${data.excuse_type === "PE" ? "Tjelesna i zdravstvena kultura" : "Redovna nastava"}`,
          `Razlog: ${excuse.data?.reasons.find((r) => r.id === data.reason_id)?.name}`,
          `Ambulanta: ${excuse.data?.clinics.find((c) => c.id === data.clinic_id)?.name}`,
          data.print_diagnosis === "true"
            ? `Šifra bolesti na PDF-u: ${selectedDiagnosis}`
            : "Šifra bolesti se ne ispisuje na PDF-u.",
          `Škola: ${data.school || "Nije navedena"}`,
          data.notes,
        );
      } else
        summary.push(
          laboratoryReferral
            ? "Laboratorijska uputnica"
            : "Vrsta uputnice: " + data.referral_code,
          referralTypes[data.referral_type],
          data.specialty,
          ...laboratoryTests.map((test) => test.code + " · " + test.name),
          data.reason,
          data.priority === "URGENT"
            ? "Prioritet: hitno"
            : "Prioritet: redovno",
          data.notes,
        );
      setDraft({
        data: laboratoryReferral
          ? {
              ...data,
              laboratory_test_codes: laboratoryTests.map((test) => test.code),
            }
          : data,
        summary,
      });
    }
  }
  async function confirm() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      await issueDocument(chart.patient.id, kind, draft.data, requestId);
      onSaved();
    } catch (e) {
      setError(readableError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        (laboratoryReferral ? "Laboratorijska uputnica" : kindLabels[kind]) +
        " · izdavanje"
      }
      onClose={onClose}
      busy={busy}
      wide
    >
      <form onSubmit={review} hidden={!!draft}>
        <p className="form-intro">
          {chart.patient.first_name} {chart.patient.last_name} ·{" "}
          {chart.patient.patient_number}
        </p>
        <div className="form-grid">
          <Field
            name="expires_on"
            label="Vrijedi do"
            type="date"
            min={today()}
            defaultValue={expiry}
            required
          />
          <Field name="encounter_id" label="Povezani pregled">
            <option value="">Bez povezivanja</option>
            {chart.encounters
              .filter((e) => !e.superseded_by)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {dateLabel(e.encountered_at)} · {e.kind}
                </option>
              ))}
          </Field>
        </div>
        {kind === "PRESCRIPTION" && (
          <>
            <p className="form-intro">
              Pretražite Osnovnu (OLL) i Dopunsku (DLL) listu te odaberite točno
              pakiranje. Provjerite smjernice i ograničenja za odabrani lijek.
            </p>
            {items.map((i, index) => (
              <section className="prescription-line" key={i}>
                <div className="section-heading">
                  <h3>Stavka {index + 1}</h3>
                  {items.length > 1 && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={"Ukloni stavku " + (index + 1)}
                      onClick={() => setItems(items.filter((x) => x !== i))}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
                <div className="form-grid">
                  <MedicationPicker
                    name={"medication_" + i}
                    onSelected={(m) =>
                      setSelectedMedications((current) => ({
                        ...current,
                        [i]: m,
                      }))
                    }
                  />
                  <Field
                    name={"dosage_" + i}
                    label="Doziranje"
                    required
                    maxLength={500}
                  />
                  <Field
                    name={"quantity_" + i}
                    label="Količina pakiranja"
                    type="number"
                    min={1}
                    max={999}
                    defaultValue={1}
                    required
                  />
                  <Field
                    name={"route_" + i}
                    label="Način primjene"
                    required
                    maxLength={200}
                  />
                  <Field
                    name={"duration_" + i}
                    label="Trajanje terapije"
                    required
                    maxLength={300}
                  />
                  <Field
                    name={"notes_" + i}
                    label="Napomena"
                    type="textarea"
                    maxLength={2000}
                  />
                </div>
              </section>
            ))}
            <button
              type="button"
              className="secondary"
              disabled={items.length >= 20}
              onClick={() => {
                setItems([...items, next]);
                setNext(next + 1);
              }}
            >
              <Plus size={14} />
              Dodaj lijek
            </button>
          </>
        )}
        {kind === "REFERRAL" && (
          <div className="form-grid spaced">
            {laboratoryReferral ? (
              <LaboratoryReferralTests
                selected={laboratoryTests}
                onChange={setLaboratoryTests}
              />
            ) : (
              <>
                <ReferenceCodeField
                  list="2.2.5"
                  name="referral_code"
                  label="Vrsta uputnice (CEZIH)"
                  required
                  defaultValue="A1"
                />
                <ReferenceCodeField
                  list="2.2.42"
                  name="examination_code"
                  label="Vrsta pregleda (SKZZ)"
                />
                <ReferenceCodeField
                  list="2.2.39"
                  name="visit_code"
                  label="Pregled (PZZ)"
                />
                <Field
                  name="specialty"
                  label="Specijalnost / odredište"
                  required
                  maxLength={200}
                />
              </>
            )}
            <DiagnosisPicker
              name="diagnosis_id"
              label="Dijagnoza"
              onSelected={(items) => setSelectedDiagnosis(items[0]?.code ?? "")}
            />
            <Field name="priority" label="Prioritet">
              <option value="REGULAR">Redovno</option>
              <option value="URGENT">Hitno</option>
            </Field>
            <div className="field-full">
              <Field
                name="reason"
                label="Razlog upućivanja"
                type="textarea"
                required
                maxLength={4000}
              />
            </div>
            <div className="field-full">
              <Field
                name="notes"
                label="Napomena"
                type="textarea"
                maxLength={4000}
              />
            </div>
          </div>
        )}
        {kind === "SCHOOL_EXCUSE" && (
          <div className="form-grid spaced">
            <Field name="excuse_type" label="Vrsta ispričnice" required>
              <option value="REGULAR">Redovna nastava</option>
              <option value="PE">Tjelesna i zdravstvena kultura</option>
            </Field>
            {excuse.data && (
              <Field
                name="clinic_id"
                label="Ambulanta izdavatelja"
                required
                defaultValue={excuse.data.doctor.clinic_id ?? ""}
              >
                <option value="">Odaberite ambulantu</option>
                {excuse.data.clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.code}
                  </option>
                ))}
              </Field>
            )}
            {excuse.data && !excuse.data.doctor.doctor_code && (
              <ErrorMessage>
                Administrator mora unijeti šifru liječnika prije izdavanja
                ispričnice.
              </ErrorMessage>
            )}
            <Field
              name="date_from"
              label="Opravdani izostanak od"
              type="date"
              defaultValue={today()}
              min={chart.patient.birth_date}
              required
            />
            <Field
              name="date_to"
              label="Opravdani izostanak do"
              type="date"
              defaultValue={today()}
              required
            />
            <Field name="reason_id" label="Razlog izostanka" required>
              <option value="">Odaberite razlog</option>
              {excuse.data?.reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Field>
            <DiagnosisPicker
              name="diagnosis_id"
              label="Šifra bolesti"
              onSelected={(items) => setSelectedDiagnosis(items[0]?.code ?? "")}
            />
            <label className="field-full">
              <input type="checkbox" name="print_diagnosis" value="true" />{" "}
              Ispiši odabranu šifru bolesti na PDF-u koji se predaje školi
            </label>
            <Field name="school" label="Škola (opcionalno)" maxLength={300} />
            <div className="field-full">
              <Field
                name="notes"
                label="Napomena"
                type="textarea"
                maxLength={4000}
              />
            </div>
          </div>
        )}
        {(error || context.error || excuse.error) && (
          <ErrorMessage>{error || context.error || excuse.error}</ErrorMessage>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Odustani
          </button>
          <button
            className="primary"
            disabled={
              context.loading ||
              !!context.error ||
              excuse.loading ||
              !!excuse.error ||
              (kind === "SCHOOL_EXCUSE" && !excuse.data?.doctor.doctor_code)
            }
          >
            Pregledaj prije izdavanja
          </button>
        </div>
      </form>
      {draft && (
        <div className="modal-content">
          <div className="confirm-box">
            <h3>Potvrda izdavanja</h3>
            {draft.summary.filter(Boolean).map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </div>
          <p className="form-intro spaced">
            Jeste li sigurni da želite izdati ovaj dokument? Nakon izdavanja bit
            će vidljiv pacijentu. Sadržaj se ne može prepisati; dokument se može
            opozvati i izdati novi.
          </p>
          <p className="signature-note">
            Interni elektronički potpis e-Zdravstva. Nije kvalificirani
            elektronički potpis.
          </p>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="modal-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              Natrag na uređivanje
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Izdavanje…" : "Potvrdi izdavanje"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
