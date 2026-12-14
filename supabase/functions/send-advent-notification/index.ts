import { createClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const getBogotaDate = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day") };
};

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const vapidKeysJson = Deno.env.get("VAPID_KEYS")!;
    const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com";

    if (!supabaseUrl || !serviceRoleKey || !vapidKeysJson) {
      return json({ error: "Missing server notification configuration" }, 500);
    }

    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);

    const vapidKeys = await webpush.importVapidKeys(JSON.parse(vapidKeysJson));
    const appServer = await webpush.ApplicationServer.new({
      contactInformation: vapidSubject,
      vapidKeys,
    });

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const isServiceRole = token === serviceRoleKey;
    if (!isServiceRole) {
      const { data: userData, error: userError } = await supabase.auth.getUser(token);
      if (userError || !userData.user) return json({ error: "Unauthorized" }, 401);

      const { data: admin, error: adminError } = await supabase
        .from("calendar_admins")
        .select("user_id")
        .eq("user_id", userData.user.id)
        .maybeSingle();

      if (adminError || !admin) return json({ error: "Forbidden" }, 403);
    }

    const body = await request.json();
    const mode = body?.mode;
    const today = getBogotaDate();
    if (today.month !== 12 || today.day < 1 || today.day > 24) {
      return json({ ok: true, skipped: "outside-advent" });
    }

    let day = Number(body?.day || today.day);
    if (mode === "daily") {
      if (!isServiceRole) return json({ error: "Forbidden" }, 403);
      day = today.day;
    } else if (mode === "publish") {
      if (isServiceRole) return json({ error: "Use daily mode for scheduled checks" }, 400);
      if (!Number.isInteger(day) || day < 1 || day > today.day || day > 24) {
        return json({ ok: true, skipped: "gift-not-released-yet" });
      }
    } else {
      return json({ error: "Invalid mode" }, 400);
    }

    const { data: gift, error: giftError } = await supabase
      .from("advent_gifts")
      .select("day,title")
      .eq("day", day)
      .maybeSingle();

    if (giftError) return json({ error: "Could not read gift" }, 500);

    const giftReady = Boolean(gift?.title?.trim());
    const eventType = giftReady ? "recipient_available" : "admin_missing";
    if (mode === "publish" && !giftReady) {
      return json({ ok: true, skipped: "gift-not-ready" });
    }

    const role = giftReady ? "recipient" : "admin";
    const { data: subscriptions, error: subscriptionsError } = await supabase
      .from("advent_push_subscriptions")
      .select("id,endpoint,p256dh,auth")
      .eq("role", role);

    if (subscriptionsError) return json({ error: "Could not read subscriptions" }, 500);
    if (!subscriptions?.length) return json({ ok: true, skipped: "no-subscriptions", role });

    // Claim the event before sending to prevent duplicate pushes from parallel invocations.
    const { error: claimError } = await supabase
      .from("advent_notification_events")
      .insert({ day, event_type: eventType });

    if (claimError?.code === "23505") {
      return json({ ok: true, skipped: "already-sent", day, eventType });
    }
    if (claimError) return json({ error: "Could not register notification event" }, 500);

    const notification = giftReady
      ? {
          title: "Tu sorpresa de hoy ya está lista ❤️",
          body: "Hay un nuevo detalle esperándote en nuestro calendario.",
          url: "/",
          tag: `advent-gift-${day}`,
        }
      : {
          title: "Te falta preparar una sorpresa 🎁",
          body: `El regalo del día ${day} todavía no está listo. Entra al panel para completarlo.`,
          url: "/admin",
          tag: `advent-missing-${day}`,
        };

    const results = await Promise.allSettled(subscriptions.map(async subscription => {
      try {
        const pushSubscriber = appServer.subscribe({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        });
        await pushSubscriber.pushTextMessage(JSON.stringify(notification), { ttl: 60 * 60 });
      } catch (error) {
        if (error instanceof webpush.PushMessageError && error.isGone()) {
          await supabase.from("advent_push_subscriptions").delete().eq("id", subscription.id);
        }
        throw error;
      }
    }));

    const delivered = results.filter(result => result.status === "fulfilled").length;
    const failed = results.length - delivered;
    if (delivered === 0) {
      // Allow a later scheduled/manual attempt if every endpoint failed.
      await supabase.from("advent_notification_events")
        .delete().eq("day", day).eq("event_type", eventType);
      return json({ ok: false, delivered, failed }, 502);
    }

    return json({ ok: true, day, eventType, delivered, failed });
  } catch (error) {
    console.error("send-advent-notification:", error);
    return json({ error: "Unexpected notification error" }, 500);
  }
});