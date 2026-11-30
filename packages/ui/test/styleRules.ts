// What the style sheets declare for an element, for one media query or for none. jsdom lays nothing out and reads no
// media query: this is how a test tells what a narrow screen is given.
type Rule = { media: string; rule: CSSRule }

const rulesOf = (rule: CSSRule): Rule[] =>
  'media' in rule
    ? [...(rule as CSSMediaRule).cssRules].map((inner) => ({ media: (rule as CSSMediaRule).media.mediaText, rule: inner }))
    : [{ media: '', rule }]

export const declared = (element: Element, property: string, media = ''): string | undefined =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .flatMap(rulesOf)
    .filter((found) => found.media === media && element.matches((found.rule as CSSStyleRule).selectorText))
    .map((found) => (found.rule as CSSStyleRule).style.getPropertyValue(property))
    .filter(Boolean)
    .at(-1)
