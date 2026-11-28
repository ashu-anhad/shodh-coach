import { api, loadMine } from "../api/client";
import { API_MODE } from "../api/mode";
import { mutate, store } from "../store";
import { AppError, delay, nowIso, uid } from "./base";

/** One-time name correction request, approved by an admin (FR-CERT-06). Admin approval arrives in round 7. */
export async function requestNameCorrection(certificateId: string, requestedName: string): Promise<void> {
  if (API_MODE) return void (await api("POST", `/api/me/certificates/${certificateId}/name-correction`, { name: requestedName }), await loadMine());
  await delay(250);
  const state = store.getState();
  const user = state.users.find((u) => u.id === state.sessionUserId);
  const cert = state.certificates.find((c) => c.id === certificateId && c.userId === user?.id);
  if (!user || !cert) throw new AppError("not_found", "Certificate not found.", 404);
  if (state.certificates.some((c) => c.userId === user.id && c.nameCorrection)) throw new AppError("already_used", "The one-time name correction was already used on one of your certificates.", 409);
  const name = requestedName.trim();
  if (name.length < 2 || name === cert.recipientName) throw new AppError("invalid_name", "Enter the corrected name.", 422);
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === certificateId);
    if (c) c.nameCorrection = { requestedName: name, status: "pending", requestedAt: nowIso() };
    d.audit.unshift({ id: uid("a"), actorId: user.id, action: "certificate.name_correction_requested", entity: cert.certificateNo, detail: `Requested name "${name}"`, createdAt: nowIso() });
  });
}

export async function decideNameCorrection(certificateId: string, approve: boolean): Promise<void> {
  await delay(200);
  mutate((d) => {
    const c = d.certificates.find((x) => x.id === certificateId);
    if (!c?.nameCorrection || c.nameCorrection.status !== "pending") return;
    c.nameCorrection.status = approve ? "approved" : "rejected";
    if (approve) c.recipientName = c.nameCorrection.requestedName;
  });
}
