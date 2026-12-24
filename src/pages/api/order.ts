import { formEndpoint } from "../../lib/endpoint";
import { parseOrder, type OrderValue } from "../../lib/forms";
import { questionnaireOnlyReceived, questionnaireReceived } from "../../lib/client-mail";
import { orderEmail } from "../../lib/mail";
import { storePickup } from "../../lib/pickup";
import { callerOf, overLimit } from "../../lib/ratelimit";
import { paypalLink } from "../../lib/order";
import { newId, orderFromForm, orderKey, saveFile } from "../../lib/records";
import { store } from "../../lib/store";
import { refreshed } from "../../lib/brand";
import { services, site } from "../../site";

export const prerender = false;

const itemName = (v: OrderValue) => `${site.name}: ${v.priced.lines.map((l) => l.name).join(", ")}`;

export const POST = formEndpoint({
  page: "/order/",
  // Basic spam brake: 20 order posts per caller every 10 minutes (counted in memory, nothing saved).
  limited: (request) => overLimit(`order:${callerOf(request)}`, 20, 10 * 60_000),
  parse: (form) => parseOrder(form, services),
  save: async (v, now) => {
    const s = store();
    const id = newId(now);
    // The Resume Helper's pickup first: it doesn't depend on the dashboard save or the email.
    try {
      await storePickup(s, id, v, now);
    } catch {
      console.error("Order: could not put the files in the pickup (the email to Nancy still has everything)");
    }
    const resume = v.resume ? await saveFile(s, id, v.resume, "Their current resume", now) : null;
    await s.setJSON(orderKey(id), { ...orderFromForm(v, id, now, resume), ...(refreshed() ? { paymentLink: "to-send" } : {}) });
    return { id, path: `/admin/orders/${id}/` };
  },
  emails: async (v, cfg, link) => {
    const id = link.match(/orders\/([^/]+)\//)?.[1] ?? "";
    const item = itemName(v);
    // The questionnaire form: a plain "got it", nothing about payment. Nancy talks to them, then sends the link.
    if (refreshed()) return [{ email: await orderEmail(v, link) }, { email: questionnaireOnlyReceived(v.name, cfg.to), to: v.email, optional: true }];
    return [
      { email: await orderEmail(v, link) },
      // Nancy's "questionnaire received" email with the payment link. If it fails, Nancy still has the order.
      {
        email: questionnaireReceived(v.name, v.priced.total, v.priced.lines.map((l) => l.name), cfg.to, paypalLink(site.paypalEmail, v.priced.total, item, { orderId: id, siteUrl: site.url })),
        to: v.email,
        optional: true,
      },
    ];
  },
  // Check out: straight to PayPal for the exact total. Without PayPal, the thank-you page.
  // The questionnaire form has no checkout: Nancy sends the payment link after talking to the client.
  thanks: (v, id) => {
    if (refreshed()) return "/thanks/?form=questionnaire";
    const pay = paypalLink(site.paypalEmail, v.priced.total, itemName(v), { orderId: id, siteUrl: site.url });
    if (pay) return pay;
    const q = new URLSearchParams({ form: "order", total: String(v.priced.total) });
    v.priced.lines.forEach((l) => q.append("item", l.name));
    return `/thanks/?${q}`;
  },
});
