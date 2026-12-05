import { useEffect, useState } from "react";
import { useResource } from "../../hooks/useResource";
import {
  searchMedicalCodes,
  type MedicalCode,
} from "../../services/medicalCodes";
import { ErrorMessage } from "../ui/Feedback";

export function LaboratoryReferralTests({
  selected,
  onChange,
}: {
  selected: MedicalCode[];
  onChange: (tests: MedicalCode[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ term: "", page: 0 });
  useEffect(() => {
    const timer = setTimeout(
      () => setQuery({ term: search.trim(), page: 0 }),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);
  const { data, loading, error } = useResource(
    () => searchMedicalCodes("2.2.30", query.term, query.page),
    query.term + ":" + query.page,
  );
  return (
    <fieldset className="field field-full">
      <legend>Laboratorijske pretrage *</legend>
      <input
        type="search"
        aria-label="Traži laboratorijske pretrage"
        placeholder="Traži po šifri ili nazivu…"
        maxLength={200}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {loading && <small role="status">Pretraživanje šifrarnika…</small>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!loading && data?.length === 0 && <p>Nema pronađenih pretraga.</p>}
      <div className="catalog-page-controls">
        <button
          type="button"
          className="secondary"
          disabled={loading || query.page === 0}
          onClick={() => setQuery({ ...query, page: query.page - 1 })}
        >
          Prethodne šifre
        </button>
        <button
          type="button"
          className="secondary"
          disabled={loading || (data?.length ?? 0) < 50}
          onClick={() => setQuery({ ...query, page: query.page + 1 })}
        >
          Sljedeće šifre
        </button>
      </div>
      <div className="laboratory-referral-options">
        {(data ?? []).map((test) => {
          const checked = selected.some((item) => item.code === test.code);
          return (
            <label key={test.code}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((item) => item.code !== test.code)
                      : [...selected, test],
                  )
                }
              />{" "}
              {test.code} · {test.name}
            </label>
          );
        })}
      </div>
      {!!selected.length && (
        <div>
          <h4>Odabrane pretrage ({selected.length})</h4>
          <ul>
            {selected.map((test) => (
              <li key={test.code}>
                <button
                  className="secondary"
                  type="button"
                  aria-label={"Ukloni " + test.code + " · " + test.name}
                  onClick={() =>
                    onChange(selected.filter((item) => item.code !== test.code))
                  }
                >
                  {test.code} · {test.name} ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
