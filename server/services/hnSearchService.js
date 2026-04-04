/**
 * Hacker News Search service — uses the free Algolia HN API.
 * No authentication required.
 */

const HN_API = 'https://hn.algolia.com/api/v1'

/**
 * Search HN stories. Returns array of { title, url, points, comments, date, source }.
 */
export async function searchStories(query, count = 10) {
  const url = `${HN_API}/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${count}`
  try {
    const res = await fetch(url)
    if (!res.ok) return []
    const data = await res.json()
    return (data.hits || []).map(h => ({
      title: h.title || '',
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      points: h.points || 0,
      comments: h.num_comments || 0,
      date: h.created_at || '',
      source: 'hackernews',
    }))
  } catch (err) {
    console.error(`[hnSearch] Error searching stories for "${query}":`, err.message)
    return []
  }
}

/**
 * Search HN comments (user discussions, complaints, feature requests).
 * Returns array of { text, url, storyTitle, storyUrl, points, date, source }.
 */
export async function searchComments(query, count = 10) {
  const url = `${HN_API}/search?query=${encodeURIComponent(query)}&tags=comment&hitsPerPage=${count}`
  try {
    const res = await fetch(url)
    if (!res.ok) return []
    const data = await res.json()
    return (data.hits || []).map(h => ({
      text: h.comment_text?.replace(/<[^>]+>/g, ' ').slice(0, 300) || '',
      url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      storyTitle: h.story_title || '',
      storyUrl: h.story_url || '',
      points: h.points || 0,
      date: h.created_at || '',
      source: 'hackernews',
    }))
  } catch (err) {
    console.error(`[hnSearch] Error searching comments for "${query}":`, err.message)
    return []
  }
}
