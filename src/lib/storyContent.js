import DOMPurify from 'dompurify'

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

export function prepareStoryHtml(content = '') {
  const value = content.trim()
  if (!value) {
    return ''
  }

  const source = /<[a-z][\s\S]*>/i.test(value)
    ? value
    : value
        .split(/\n\s*\n/)
        .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
        .join('')

  const document = new DOMParser().parseFromString(source, 'text/html')
  document.querySelectorAll('iframe').forEach((frame) => {
    const sourceUrl = frame.getAttribute('src')
    try {
      const url = new URL(sourceUrl)
      const allowedHosts = [
        'www.youtube-nocookie.com',
        'www.youtube.com',
        'player.vimeo.com',
        'open.spotify.com',
        'w.soundcloud.com',
      ]

      if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname)) {
        frame.remove()
      }
    } catch {
      frame.remove()
    }
  })

  return DOMPurify.sanitize(document.body.innerHTML, {
    ADD_TAGS: ['iframe'],
    ADD_ATTR: [
      'allow',
      'allowfullscreen',
      'frameborder',
      'height',
      'loading',
      'referrerpolicy',
      'src',
      'width',
    ],
  })
}
