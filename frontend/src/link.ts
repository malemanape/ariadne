// Shareable links: /r/<owner>/<repo> opens a city (a folder built on its own ends in /tree/HEAD/<path>, as on GitHub),
// and ?ask= puts a question in the Ask box.
const GITHUB = 'https://github.com/'
export const MAX_QUESTION = 500  // characters, as in the backend

export const linkTo = (repoUrl: string, question = '') =>
  `/r/${repoUrl.replace(GITHUB, '').split('/').map(encodeURIComponent).join('/')}${question && `?ask=${encodeURIComponent(question)}`}`

export function readLink({ pathname, search }: { pathname: string; search: string }) {
  const repo = /^\/r\/([^/]+\/[^/]+.*?)\/*$/.exec(pathname)?.[1]
  if (!repo) return null
  try {
    return { url: GITHUB + decodeURIComponent(repo), ask: (new URLSearchParams(search).get('ask') ?? '').trim().slice(0, MAX_QUESTION) }
  } catch {  // a broken % in the address
    return null
  }
}
