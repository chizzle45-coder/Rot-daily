export default async function handler(req, res) {
  // Only allow POST requests from your game frontend
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { userInput, category, title, existingExamples, priorGuesses } = req.body || {};

  if (!userInput || typeof userInput !== 'string') {
    return res.status(400).json({ error: 'Missing userInput' });
  }

  // Read the secret API key from Vercel's Environment Variables
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      isValid: false,
      isDuplicate: false,
      canonicalName: userInput,
      score: 100,
      reason: 'Server configuration error: missing GEMINI_API_KEY.'
    });
  }

  const systemPrompt = `You are the "AI Lore Judge" for ROT DAILY, a reverse-scored trivia game about internet memes, TikTok/Reels brain rot, Gen Alpha slang, streamers, and internet subcultures.
Your job is to determine if the player's submitted answer is a REAL, legitimate, recognizable meme/slang/lore item that genuinely fits the given trivia prompt, even though it was too niche for our local database.

Rules:
1. Be fair but strict against made-up gibberish, random everyday words that aren't memes, or off-topic answers.
2. If the answer is essentially the exact same meme/person/term already listed in "Already Guessed by Player", mark isValid: false and isDuplicate: true.
3. If it IS a real, valid internet meme/brain rot item that fits the prompt, assign an obscurityScore from 1 to 4 (1 = ultra-obscure deep cut lore, 2 = very niche meme, 3 = moderately niche, 4 = recognizable subculture meme).
4. Provide a snappy, entertaining 1-sentence explanation or brain-rot roast (max 95 characters).`;

  const userQuery = `Prompt Category: ${category}
Prompt Question: "${title}"
Examples in database: ${existingExamples}
Already Guessed by Player: ${priorGuesses || 'None'}

Player's Submitted Answer: "${userInput.slice(0, 60)}"

Evaluate whether "${userInput.slice(0, 60)}" legitimately fits the prompt.`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: userQuery }] }],
          systemInstruction: { parts: [{ text: systemPrompt }] },
          generationConfig: {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: 'minimal' },
            responseSchema: {
              type: 'OBJECT',
              properties: {
                isValid: { type: 'BOOLEAN' },
                isDuplicate: { type: 'BOOLEAN' },
                canonicalName: { type: 'STRING' },
                obscurityScore: { type: 'INTEGER' },
                reason: { type: 'STRING' }
              },
              required: ['isValid', 'isDuplicate', 'canonicalName', 'obscurityScore', 'reason']
            }
          }
        })
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini API returned status ${response.status}`);
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      throw new Error('Empty response from Gemini');
    }

    const parsed = JSON.parse(rawText);
    const isDuplicate = Boolean(parsed.isDuplicate);
    const isValid = Boolean(parsed.isValid) && !isDuplicate;
    const clampedScore = Math.max(1, Math.min(4, Number(parsed.obscurityScore) || 2));

    return res.status(200).json({
      isValid,
      isDuplicate,
      canonicalName: (parsed.canonicalName || userInput).trim(),
      score: isValid ? clampedScore : 100,
      reason: (parsed.reason || (isValid ? 'Verified deep-cut internet lore.' : 'Not recognized in brain rot archives.')).trim()
    });
  } catch (error) {
    console.error('AI Lore Judge Error:', error);
    return res.status(200).json({
      isValid: false,
      isDuplicate: false,
      canonicalName: userInput,
      score: 100,
      reason: 'Not found in database (AI Judge temporarily unavailable).'
    });
  }
}
