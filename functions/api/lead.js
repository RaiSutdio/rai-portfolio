function clean(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.AI) return Response.json({ error: "The AI assistant is not connected. Please contact us by WhatsApp or email." }, { status: 503 });
    if (!env.SHEETS_WEBHOOK_URL || !env.LEAD_WEBHOOK_SECRET) {
      return Response.json({ error: "Online enquiry submission is not configured yet. Please contact us by WhatsApp or email." }, { status: 503 });
    }

    const body = await request.json();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (!messages.length || messages.length > 40) return Response.json({ error: "Please continue the conversation before submitting an enquiry." }, { status: 400 });

    const transcript = messages.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: clean(m.content, 1500)
    })).filter((m) => m.content);

    const extraction = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        {
          role: "system",
          content: 'Extract only facts the visitor explicitly provided. Return ONLY valid JSON with keys: name, business_type, project_type, platform, features, timeline, budget, contact_preference, email, phone, summary. Use empty strings for unknown values. Never infer missing facts. Do not include markdown or extra text.'
        },
        { role: "user", content: JSON.stringify(transcript).slice(0, 20000) }
      ],
      max_completion_tokens: 350,
      temperature: 0.1,
      chat_template_kwargs: { enable_thinking: false }
    });

    let raw = typeof extraction === "string" ? extraction : (extraction.choices?.[0]?.message?.content || extraction.response || extraction.result || "");
    raw = String(raw).trim();
    const firstBrace = raw.indexOf("{");
    const lastBrace = raw.lastIndexOf("}");
    if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error("Lead extraction did not return JSON");
    const lead = JSON.parse(raw.slice(firstBrace, lastBrace + 1));

    const record = {
      name: clean(lead.name, 120),
      business_type: clean(lead.business_type, 160),
      project_type: clean(lead.project_type, 200),
      platform: clean(lead.platform, 120),
      features: clean(lead.features, 700),
      timeline: clean(lead.timeline, 120),
      budget: clean(lead.budget, 120),
      contact_preference: clean(lead.contact_preference, 100),
      email: clean(lead.email, 200),
      phone: clean(lead.phone, 100),
      summary: clean(lead.summary, 1000)
    };

    if (!record.name || !record.project_type) {
      return Response.json({ error: "Please share your name and a little about the project before submitting. Your details have not been sent." }, { status: 422 });
    }

    const webhookResponse = await fetch(env.SHEETS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: env.LEAD_WEBHOOK_SECRET, lead: record })
    });
    if (!webhookResponse.ok) {
      console.error("Lead webhook returned", webhookResponse.status);
      return Response.json({ error: "We couldn't save your enquiry just now. Please try WhatsApp or email instead." }, { status: 502 });
    }
    const webhookResult = await webhookResponse.json().catch(() => null);
    if (!webhookResult || webhookResult.success !== true) {
      console.error("Lead webhook did not confirm saving the enquiry");
      return Response.json({ error: "We couldn't confirm that your enquiry was saved. Please try WhatsApp or email instead." }, { status: 502 });
    }

    return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Rai lead submission error:", error);
    return Response.json({ error: "We couldn't process your enquiry. Please contact us by WhatsApp or email." }, { status: 500 });
  }
}
