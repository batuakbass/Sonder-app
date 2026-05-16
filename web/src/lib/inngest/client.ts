import { Inngest } from "inngest";

/**
 * Tek noktadan Inngest client.
 * EventKey production'da INNGEST_EVENT_KEY env'inden okunur.
 * Dev'de Inngest dev server otomatik bağlanır.
 *
 * NOT: v4'te EventSchemas API farklı; tipleri handler içinde manuel cast ediyoruz.
 */
export const inngest = new Inngest({
  id: "kozmos",
});
