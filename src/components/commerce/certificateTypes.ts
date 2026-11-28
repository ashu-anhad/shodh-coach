import type { Certificate } from "~/lib/types";

export const CERT_TYPE: Record<Certificate["type"], string> = {
  completion: "Certificate of completion", participation: "Certificate of participation", learning_path: "Learning path certificate", distinction: "Certificate of distinction",
};
