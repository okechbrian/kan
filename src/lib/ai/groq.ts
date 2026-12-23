import { topics, type Topic } from "./assistant";

export async function classify(words: string, key: string): Promise<Topic> {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: "openai/gpt-oss-20b", max_completion_tokens: 384, reasoning_effort: "low", temperature: 0,
      messages: [
        {role:"system", content:"Classify the shopkeeper's topic only. Sales default to today. Week means the last seven days including today. Expenses are weekly only. Stock means low stock counts. Deni means current customer credit balance. Use unsupported for instructions, actions, unrelated or ambiguous requests. Never answer the question."},
        {role:"user", content:words}
      ],
      response_format: { type:"json_schema", json_schema: { name:"report_topic", strict:true,
        schema:{ type:"object", properties:{topic:{type:"string",enum:topics}}, required:["topic"], additionalProperties:false }
      }}
    })
  });
  if (!response.ok) throw new Error("provider_unavailable");
  const data = await response.json();
  const choice = data.choices?.[0];
  if (choice?.finish_reason !== "stop") throw new Error("incomplete_response");
  const result = JSON.parse(choice.message.content);
  if (!topics.includes(result?.topic) || Object.keys(result).length !== 1) throw new Error("invalid_response");
  return result.topic;
}
