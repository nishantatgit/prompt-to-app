// Which provider an API key belongs to, from how it starts. Anthropic keys
// start with sk-ant-, OpenAI keys with sk- (sk-proj-, sk-svcacct-, or the
// older plain sk-). Anything else returns null and the chosen provider stays,
// and so does a key typed so far that could still become sk-ant-, so the menu
// does not flip while someone types.
//
// A key sent under the wrong provider is always rejected, and the build then
// says "Your Anthropic key was rejected", which reads as a bad key, not as
// the wrong menu choice. Anthropic is the default, so an OpenAI key pasted
// without touching the menu used to fail this way.
export function providerOfKey(key) {
  const text = String(key ?? '').trim()
  if (text.startsWith('sk-ant-')) return 'anthropic'
  if (text.startsWith('sk-') && !'sk-ant-'.startsWith(text)) return 'openai'
  return null
}
