// scripts/lib/area-title-filter.cjs: the title filter for catchup-state.js's
// area-scoped PR and issue lists. GitHub search reads a quoted regex such as
// "a|b|c" as one phrase and matches nothing, so the lists are fetched wide and
// filtered here. Pure, so it is unit tested directly.

function filterByAreaTitle(items, pattern, limit) {
  if (!pattern) return items.slice(0, limit);
  const re = new RegExp(pattern, 'i');
  return items
    .filter((item) => typeof item.title === 'string' && re.test(item.title))
    .slice(0, limit);
}

module.exports = { filterByAreaTitle };
