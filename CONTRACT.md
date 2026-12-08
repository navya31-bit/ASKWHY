# AskWhy Shared API Contract (`POST /api/chat`)

## Request (Frontend -> Backend)
```json
{
  "sessionId": "abc-123",
  "userMessage": "I don't know whether to take a job or do my master's.",
  "forceSummary": false
}

{
  "track": "Career Decision",
  "step": 2,
  "maxSteps": 4,
  "dimension": "Core Trade-offs",
  "isComplete": false,
  "botMessage": "If you had to choose today, what feels harder to give up: immediate income or deeper specialization?",
  "clarityBrief": null
}