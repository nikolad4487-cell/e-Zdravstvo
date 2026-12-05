import { useState } from "react";
import type { z } from "zod";
import { useResource } from "../../hooks/useResource";
import {
  skolehrOptions,
  skolehrPreview,
  skolehrRequest,
  skolehrResult,
} from "../../services/skolehr";
import { dateLabel, readableError } from "../../utils/format";
import { ErrorMessage } from "../ui/Feedback";
import { Field, values } from "../ui/Fields";
import { Modal } from "../ui/Modal";

export function SkolehrImport({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: z.infer<typeof skolehrResult>) => void;
}) {
  const options = useResource(
    () => skolehrRequest({ action: "options" }, skolehrOptions),
    "skolehr-import-options",
  );
  const [preview, setPreview] = useState<{
    classId: string;
    doctorId: string;
    roster: z.infer<typeof skolehrPreview>;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function review(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { class_id, doctor_id } = values(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const roster = await skolehrRequest(
        { action: "preview", class_id, doctor_id },
        skolehrPreview,
      );
      setPreview({ classId: class_id, doctorId: doctor_id, roster });
    } catch (error) {
      setError(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      onImported(
        await skolehrRequest(
          {
            action: "import",
            class_id: preview.classId,
            doctor_id: preview.doctorId,
            digest: preview.roster.digest,
          },
          skolehrResult,
        ),
      );
    } catch (error) {
      setError(readableError(error));
    } finally {
      setBusy(false);
    }
  }

  const doctor = options.data?.doctors.find(
    (item) => item.id === preview?.doctorId,
  );
  const schoolClass = options.data?.classes.find(
    (item) => item.id === preview?.classId,
  );
  return (
    <Modal
      title="Prijenos učenika iz e-Dnevnika"
      onClose={onClose}
      busy={busy}
      wide
    >
      {options.loading && (
        <p role="status">Dohvaćanje razreda iz e-Dnevnika…</p>
      )}
      {(options.error || error) && (
        <ErrorMessage>{options.error || error}</ErrorMessage>
      )}
      {options.data?.classes.length === 0 && (
        <p>U povezanoj školi nema aktivnih razreda.</p>
      )}
      {!!options.data?.classes.length && (
        <form onSubmit={review} hidden={!!preview}>
          <div className="form-grid">
            <Field label="Razred iz e-Dnevnika" name="class_id" required>
              <option value="">Odaberite razred</option>
              {options.data.classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Field>
            <Field label="Liječnik školske medicine" name="doctor_id" required>
              <option value="">Odaberite liječnika</option>
              {options.data.doctors.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.institution}
                  {item.clinic ? " (" + item.clinic + ")" : ""}
                </option>
              ))}
            </Field>
          </div>
          <div className="modal-actions">
            <button type="submit" className="primary" disabled={busy}>
              Pregledaj popis
            </button>
          </div>
        </form>
      )}
      {preview && (
        <>
          <h3>
            {schoolClass?.name} · {doctor?.name}
          </h3>
          <p>
            Prijenos će liječniku omogućiti pristup kartonima s popisa.
            Koristite samo izmišljene testne podatke.
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ime i prezime</th>
                  <th>Datum rođenja</th>
                </tr>
              </thead>
              <tbody>
                {preview.roster.students.map((student, index) => (
                  <tr key={index}>
                    <td>
                      {student.first_name} {student.last_name}
                    </td>
                    <td>{dateLabel(student.birth_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="modal-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setPreview(undefined);
                setError("");
              }}
            >
              Natrag
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy
                ? "Prijenos…"
                : `Prenesi učenike (${preview.roster.students.length})`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
