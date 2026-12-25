/**
 * Who runs the site and how to reach them, shown on /contact, /about and /refunds. The values come from .env (compiled
 * in at build time, and public), so personal details stay out of the repository. Anything unset isn't shown.
 */
const read = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export const operator = {
  email: read(import.meta.env.PUBLIC_CONTACT_EMAIL) ?? "support@bullorbear.in",
  /** The legal name registered with the payment provider. */
  name: read(import.meta.env.PUBLIC_OPERATOR_NAME),
  address: read(import.meta.env.PUBLIC_OPERATOR_ADDRESS),
  phone: read(import.meta.env.PUBLIC_CONTACT_PHONE),
  /** When the phone is answered, e.g. "Monday to Friday, 10 am to 6 pm IST". */
  hours: read(import.meta.env.PUBLIC_SUPPORT_HOURS),
  /** The person responsible for complaints (India's E-Commerce Rules 2020, rule 4). */
  grievanceOfficer: read(import.meta.env.PUBLIC_GRIEVANCE_OFFICER),
};
