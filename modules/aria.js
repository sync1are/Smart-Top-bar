'use strict'

const { desktopCapturer } = require('electron')

async function takeScreenshot() {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1920, height: 1080 } })
  const primary = sources[0] || sources.find(s => s.name === 'Entire Screen')
  if (primary) {
    return primary.thumbnail.toDataURL()
  }
  return null
}

async function describeScreenshot(base64Image, config) {
  const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.nvidiaKey}`,
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      model: 'qwen/qwen3.5-122b-a10b',
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Describe what you see on this screen in extreme detail, especially any code, text, or applications open. You are providing this description to another AI who cannot see the screen, so be precise.' },
          { type: 'image_url', image_url: { url: base64Image } }
        ]
      }],
      max_tokens: 1024
    }),
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(`Vision NIM HTTP ${res.status}`)
  const data = await res.json()
  return data.choices[0].message.content
}

/**
 * modules/aria.js
 * Fetch wrapper for ARIA providers.
 */

function prepareNvidiaMessages(messages) {
  return messages.map(msg => {
    if (msg.images && Array.isArray(msg.images) && msg.images.length > 0) {
      const content = [{ type: "text", text: msg.content || "Analyze this image." }];
      msg.images.forEach(img => {
        content.push({
          type: "image_url",
          image_url: { url: `data:image/jpeg;base64,${img}` }
        });
      });
      return { ...msg, content, images: undefined };
    }
    return msg;
  });
}

async function query (messages, config) {
  try {
    const history = Array.isArray(messages) ? messages : [{ role: 'user', content: messages }]
    const latestText = history[history.length - 1].content
    const provider = config.provider || 'openai'
    
    if (provider === 'openai') {
      if (!config.openaiKey) throw new Error('OpenAI API Key is missing. Configure it in Settings.')
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.openaiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-3.5-turbo',
          messages: history
        }),
        signal: AbortSignal.timeout(15_000)
      })
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status} ${res.statusText}`)
      const data = await res.json()
      return { success: true, response: data.choices[0].message.content }
    }
    
    if (provider === 'gemini') {
      if (!config.geminiKey) throw new Error('Gemini API Key is missing. Configure it in Settings.')
      const model = config.aiModel || 'gemini-1.5-flash'
      const geminiHistory = history.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }))
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: geminiHistory }),
        signal: AbortSignal.timeout(15_000)
      })
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status} ${res.statusText}`)
      const data = await res.json()
      const answer = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No response'
      return { success: true, response: answer }
    }
    
    if (provider === 'nvidia') {
      if (!config.nvidiaKey) throw new Error('Nvidia NIM API Key is missing. Configure it in Settings.')
      
      const model = config.aiModel || 'mistralai/mistral-small-4-119b-2603'
      const nvidiaMessages = prepareNvidiaMessages(history)

      const reqBody = {
        model: model,
        messages: nvidiaMessages,
        max_tokens: 1024,
        tools: [{
          type: "function",
          function: {
            name: "take_screenshot",
            description: "Takes a screenshot of the user's current screen and returns a detailed text description of what is visible on the screen. Use this when the user asks about their screen."
          }
        }]
      }

      // Suppress thinking for Qwen models
      if (model.toLowerCase().includes('qwen')) {
        reqBody.extra_body = {
          chat_template_kwargs: { enable_thinking: false },
          reasoning_budget: 0
        }
      }

      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.nvidiaKey}`,
          'Accept': 'application/json'
        },
        body: JSON.stringify(reqBody),
        signal: AbortSignal.timeout(20_000)
      })
      if (!res.ok) throw new Error(`Nvidia NIM HTTP ${res.status} ${res.statusText}`)
      const data = await res.json()
      
      const message = data.choices[0].message;
      if (message.tool_calls && message.tool_calls.length > 0) {
        const toolCall = message.tool_calls[0];
        if (toolCall.function.name === 'take_screenshot') {
          const imgBase64 = await takeScreenshot();
          
          history.push(message);
          
          if (imgBase64) {
            // Simulated user message with image for vision-capable models
            history.push({
              role: "tool",
              tool_call_id: toolCall.id,
              name: "take_screenshot",
              content: "Screenshot captured. Analyzing the provided image..."
            });
            history.push({
              role: 'user',
              content: 'Analyze this screenshot.',
              images: [imgBase64.split(',')[1]]
            });
          } else {
            history.push({
              role: "tool",
              tool_call_id: toolCall.id,
              name: "take_screenshot",
              content: "Could not capture screen."
            });
          }
          
          // Re-query with the tool response/image
          return await query(history, config);
        }
      }
      
      return { success: true, response: message.content }
    }
    
    // Legacy Localhost
    const endpoint = config.endpoint || 'http://localhost:5000'
    const res = await fetch(`${endpoint}/prompt`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ prompt: latestText }),
      signal:  AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
    const data = await res.json()
    const response = data.response ?? data.text ?? data.answer ?? JSON.stringify(data)
    return { success: true, response }

  } catch (e) {
    return { success: false, error: e.message }
  }
}

module.exports = { query }