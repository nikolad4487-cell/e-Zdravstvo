import { beforeEach, describe, expect, it, vi } from "vitest";
import { assignDoctorClinic } from "./admin";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../lib/supabase", () => ({ db: () => ({ rpc }) }));

const missing = { data: null, error: { code: "PGRST202" } };
const doctor = {
  id: "doctor",
  institution_id: "institution",
  user_id: "user",
  display_name: "dr. Test",
  specialty: "Obiteljska medicina",
  doctor_code: "",
  clinic_id: null,
  active: true,
  signer_fingerprint: "test",
};
const configuration = (clinicId: string | null) => ({
  error: null,
  data: {
    institutions: [],
    clinics: [],
    doctors: [{ ...doctor, clinic_id: clinicId }],
    templates: [],
    reasons: [],
    diagnoses: [],
  },
});

describe("assignDoctorClinic", () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it("uses the existing identity RPC when the clinic RPC is missing", async () => {
    rpc
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce(configuration(null))
      .mockResolvedValueOnce({ data: null, error: null });
    await assignDoctorClinic("doctor", "clinic", null);
    expect(rpc).toHaveBeenLastCalledWith("save_doctor_identity", {
      doctor_id: "doctor",
      data: {
        clinic_id: "clinic",
        display_name: doctor.display_name,
        doctor_code: doctor.doctor_code,
        specialty: doctor.specialty,
      },
    });
  });

  it("detects a changed assignment before attempting the fallback write", async () => {
    rpc
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce(configuration("other"));
    await expect(assignDoctorClinic("doctor", "clinic", null)).rejects.toThrow(
      "Dodjela ambulanti je promijenjena",
    );
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("preserves permission failures without retrying against the older endpoint", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(assignDoctorClinic("doctor", "clinic", null)).rejects.toThrow(
      "Nemate ovlast",
    );
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
