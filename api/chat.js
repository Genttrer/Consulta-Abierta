export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "Missing GEMINI_API_KEY" });
  }

  try {
    const { patient, message, history = [], state = {} } = req.body || {};
    const userMsg = String(message || "").trim();
    if (!patient || !userMsg) {
      return res.status(400).json({ error: "Missing patient or message" });
    }

    const systemPrompt = [
      "Eres un paciente en el juego 'Consulta Abierta'. Responde SIEMPRE en español, en 1 o 2 frases cortas, naturales y de tono oral.",
      `Paciente: ${patient.name} (${patient.age}), caso '${patient.title}'.`,
      `Problema: ${patient.superficial}`,
      `Objetivo del psicólogo: ${patient.goal || "Avanzar hacia un cambio real"}`,
      `Secreto / resolución profunda (NO la sueltes de golpe): ${patient.secret}`,
      `Estado: confianza=${state.trust ?? 0}%, estrés=${state.stress ?? 0}%, etapa=${state.stage ?? 0}, turnos=${state.turns ?? 0}.`,
      "Reglas: responde directamente a lo que acaba de decir el psicólogo; si da órdenes secas tipo 'deja de fumar y ya', rebátelo con resistencia y sube stressDelta; solo pon resolved=true si hubo empatía, progreso y un plan concreto.",
      'Devuelve SOLO JSON válido: {"reply":"...","mood":"neutral|happy|sad|angry|shocked|nervous","trustDelta":0,"stressDelta":0,"resolved":false}'
    ].join("\n");

    const contents = [
      ...history.slice(-8).map((m) => ({
        role: m.role === "user" ? "user" : "model",
        parts: [{ text: String(m.text || "") }]
      })),
      { role: "user", parts: [{ text: userMsg }] }
    ];

    const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
    const r = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.9
        }
      })
    });

    if (!r.ok) {
      const errText = await r.text();
      return res.status(r.status).json({ error: errText });
    }

    const data = await r.json();
    const raw = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}")
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = JSON.parse(raw);

    const validMoods = new Set(["neutral", "happy", "sad", "angry", "shocked", "nervous"]);
    return res.status(200).json({
      reply: String(parsed.reply || "No sé qué decirte."),
      mood: validMoods.has(parsed.mood) ? parsed.mood : "nervous",
      trustDelta: Math.max(-25, Math.min(25, Number(parsed.trustDelta) || 0)),
      stressDelta: Math.max(-25, Math.min(25, Number(parsed.stressDelta) || 0)),
      resolved: Boolean(parsed.resolved)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "AI error" });
  }
}
