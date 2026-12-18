use comrak::Arena;
use comrak::nodes::{AstNode, NodeLink, NodeValue};
use regex::Regex;
use std::borrow::Cow;
use std::sync::LazyLock;

// Matches file paths in plain text:
// - Windows absolute: C:/ or C:\
// - Unix absolute: /some/dir/file (requires at least one slash-separated segment)
// - Relative: ./ or ../
// - Home directory: ~/
static PATH_REGEX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?:^|\s)([A-Za-z]:[/\\][^\s<>"'|?*`]*|(?:\./|\.\./|~/)[^\s<>"'|?*`]+|/(?:[^/\s<>"'|?*`]+/)+(?:[^/\s<>"'|?*`]+)?)"#,
    )
    .expect("Invalid PATH_REGEX pattern")
});

// Matches wikilinks: `[[target]]` or `[[label|target]]`. The target (group 2)
// may be a note name or a relative path; the label (group 3) is optional
// display text. A leading `!` (group 1) marks an embed, which is left literal.
static WIKILINK_REGEX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(!?)\[\[([^\[\]|]+)(?:\|([^\[\]|]+))?\]\]").expect("Invalid WIKILINK_REGEX pattern"));

const HEX_DIGITS: &[u8; 16] = b"0123456789ABCDEF";

/// Returns true if `node` is inside a code, pre, or link context where
/// path/wikilink linkification should be suppressed.
fn is_in_code_or_link<'a>(node: &'a AstNode<'a>) -> bool {
    node.ancestors().any(|ancestor| {
        matches!(
            ancestor.data.borrow().value,
            NodeValue::Code(_)
                | NodeValue::CodeBlock(_)
                | NodeValue::HtmlBlock(_)
                | NodeValue::HtmlInline(_)
                | NodeValue::Link(_)
                | NodeValue::Image(_)
        )
    })
}

/// Percent-encodes a file path into `out`, keeping unreserved characters and
/// `/` intact. Already-percent-encoded escapes (`%HH`) pass through unchanged
/// so a pre-encoded path is not double-encoded; a lone `%` is encoded as `%25`.
fn percent_encode_into(out: &mut String, s: &str) {
    out.reserve(s.len());
    let mut buf = [0; 4];
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            'A'..='Z' | 'a'..='z' | '0'..='9' | '-' | '_' | '.' | '~' | '/' => out.push(c),
            '%' => {
                let mut lookahead = chars.clone();
                match (
                    lookahead.next().filter(|c| c.is_ascii_hexdigit()),
                    lookahead.next().filter(|c| c.is_ascii_hexdigit()),
                ) {
                    (Some(h1), Some(h2)) => {
                        chars.next();
                        chars.next();
                        out.push('%');
                        out.push(h1);
                        out.push(h2);
                    },
                    _ => out.push_str("%25"),
                }
            },
            _ => {
                let encoded = c.encode_utf8(&mut buf);
                for &b in encoded.as_bytes() {
                    out.push('%');
                    out.push(HEX_DIGITS[(b >> 4) as usize] as char);
                    out.push(HEX_DIGITS[(b & 0x0F) as usize] as char);
                }
            },
        }
    }
}

/// Escapes characters with special meaning in HTML text / attributes into `out`.
fn html_escape_into(out: &mut String, s: &str) {
    out.reserve(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
}

/// A single link replacement: span of `text` consumed by the link plus the
/// encoded target and visible label.
struct LinkMatch {
    start: usize,
    end: usize,
    href: String,
    display: String,
    class: &'static str,
}

/// Renders an anchor as raw HTML, as used by the preview (which sanitises the
/// result in the frontend).
fn raw_html_link(href: &str, display: &str, class: &str) -> String {
    let mut link = String::from("<a href=\"");
    link.push_str(href);
    link.push_str("\" class=\"");
    link.push_str(class);
    link.push_str("\" style=\"color: var(--accent-filepath); text-decoration: underline; cursor: pointer;\">");
    html_escape_into(&mut link, display);
    link.push_str("</a>");
    link
}

/// Walks the AST and rewrites matches of `regex` inside plain text nodes into
/// link nodes, operating purely on text nodes so existing HTML attributes are
/// never touched. Raw HTML anchors are emitted when `emit_html` is true; in
/// safe-HTML mode real comrak `Link` nodes are built instead, because raw HTML
/// is dropped by the renderer. For each match, `build_link` returns the splice
/// or `None` to skip the match, leaving its text in place.
fn linkify_text_nodes<'a>(
    arena: &'a Arena<'a>,
    root: &'a AstNode<'a>,
    regex: &'static Regex,
    emit_html: bool,
    build_link: impl Fn(&regex::Captures<'_>) -> Option<LinkMatch>,
) {
    let text_nodes: Vec<&AstNode<'_>> = root
        .descendants()
        .filter(|node| matches!(node.data.borrow().value, NodeValue::Text(_)) && !is_in_code_or_link(node))
        .collect();

    for node in text_nodes {
        let node_data = node.data.borrow();
        let text = match &node_data.value {
            NodeValue::Text(t) => t.as_ref(),
            _ => continue,
        };

        let mut captures = regex.captures_iter(text).peekable();
        if captures.peek().is_none() {
            continue;
        }

        let mut last_end = 0;
        let mut new_nodes: Vec<&AstNode<'_>> = Vec::new();
        let mut spliced = false;

        for cap in captures {
            let Some(link) = build_link(&cap) else {
                continue;
            };

            let before = &text[last_end..link.start];
            if !before.is_empty() {
                let n = arena.alloc(AstNode::from(NodeValue::Text(Cow::Owned(before.to_string()))));
                new_nodes.push(n);
            }

            if emit_html {
                let anchor = raw_html_link(&link.href, &link.display, link.class);
                new_nodes.push(arena.alloc(AstNode::from(NodeValue::HtmlInline(anchor))));
            } else {
                let mut node_link = NodeLink::default();
                node_link.url = link.href;
                node_link.title = String::new();
                let link_node = arena.alloc(AstNode::from(NodeValue::Link(Box::new(node_link))));
                link_node.append(arena.alloc(AstNode::from(NodeValue::Text(Cow::Owned(link.display)))));
                new_nodes.push(link_node);
            }

            last_end = link.end;
            spliced = true;
        }

        if !spliced {
            continue;
        }
        if last_end < text.len() {
            let tail = &text[last_end..];
            let n = arena.alloc(AstNode::from(NodeValue::Text(Cow::Owned(tail.to_string()))));
            new_nodes.push(n);
        }

        for new_node in new_nodes {
            node.insert_before(new_node);
        }
        node.detach();
    }
}

/// Builds a wikilink splice for a `[[target]]` / `[[label|target]]` match, or
/// `None` when the target is blank or the link is an embed (`![[target]]`).
/// The whole `[[...]]` span is consumed.
fn build_wikilink_link(cap: &regex::Captures<'_>) -> Option<LinkMatch> {
    let full = cap.get(0)?;
    if !cap.get(1)?.as_str().is_empty() {
        return None;
    }
    let target = cap.get(2)?.as_str().trim();

    if target.is_empty() {
        return None;
    }

    let display = cap
        .get(3)
        .map(|m| m.as_str().trim())
        .filter(|s| !s.is_empty())
        .unwrap_or(target);

    let mut href = String::new();
    percent_encode_into(&mut href, target);
    Some(LinkMatch {
        start: full.start(),
        end: full.end(),
        href,
        display: display.to_string(),
        class: "wikilink",
    })
}

/// Walks the AST and replaces `[[target]]` / `[[label|target]]` wikilinks with
/// link nodes. Runs before file-path linkification so a wikilink target is
/// rendered as a single link instead of being split apart.
pub(super) fn linkify_wikilinks_ast<'a>(arena: &'a Arena<'a>, root: &'a AstNode<'a>, emit_html: bool) {
    linkify_text_nodes(arena, root, &WIKILINK_REGEX, emit_html, build_wikilink_link);
}

/// Characters trimmed from the end of a matched file path when they are
/// sentence punctuation rather than part of the path ("Open /a/b.txt, ...").
static TRAILING_PATH_PUNCT: &[char] = &['.', ',', ';', ':', '!', '?'];

/// Builds a file-path splice for a path match, keeping the leading whitespace
/// captured by the regex in the "before" text. Trailing sentence punctuation
/// is left as plain text so it is not swallowed into the link's label/href.
fn build_file_path_link(cap: &regex::Captures<'_>) -> Option<LinkMatch> {
    let path_match = cap.get(1)?;
    let path = path_match.as_str();
    let trimmed = path.trim_end_matches(|c: char| TRAILING_PATH_PUNCT.contains(&c));
    let link_end = path_match.start() + trimmed.len();

    let mut href = String::new();
    percent_encode_into(&mut href, trimmed);
    Some(LinkMatch {
        start: path_match.start(),
        end: link_end,
        href,
        display: trimmed.to_string(),
        class: "file-path-link",
    })
}

/// Walks the AST and replaces file-path text segments with link nodes.
pub(super) fn linkify_file_paths_ast<'a>(arena: &'a Arena<'a>, root: &'a AstNode<'a>, emit_html: bool) {
    linkify_text_nodes(arena, root, &PATH_REGEX, emit_html, build_file_path_link);
}

#[cfg(test)]
mod tests {
    use crate::markdown::{config::MarkdownFlavor, renderer::MarkdownOptions};

    fn render_gfm(content: &str) -> String {
        crate::markdown::renderer::render_markdown(
            content,
            MarkdownOptions {
                flavor: MarkdownFlavor::Gfm,
                ..Default::default()
            },
        )
        .expect("render should succeed")
        .html
    }

    #[test]
    fn renders_wikilink_as_link() {
        let html = render_gfm("See [[notes/foo]] for details.\n");
        assert!(html.contains(r#"<a href="notes/foo" class="wikilink""#));
        assert!(html.contains(">notes/foo</a>"));
    }

    #[test]
    fn leaves_embed_wikilinks_literal() {
        let html = render_gfm("![[image.png]] and ![[note|label]]\n");
        assert!(!html.contains("class=\"wikilink\""), "embeds must not linkify: {html}");
        assert!(html.contains("![[image.png]]"), "{html}");
        assert!(html.contains("![[note|label]]"), "{html}");
    }

    #[test]
    fn preserves_surrounding_text_around_embeds() {
        let html = render_gfm("See ![[image.png]] here.\n");
        assert!(!html.contains("class=\"wikilink\""), "{html}");
        assert!(html.contains("See ![[image.png]] here."), "embed text was lost: {html}");
    }

    #[test]
    fn preserves_text_between_links_and_embeds() {
        let html = render_gfm("[[notes/foo]] then ![[image.png]] after.\n");
        assert!(html.contains(">notes/foo</a>"), "{html}");
        assert!(html.contains(" then "), "text between links was lost: {html}");
        assert!(html.contains("![[image.png]]"), "{html}");
        assert!(html.contains(" after."), "trailing text was lost: {html}");
    }

    #[test]
    fn renders_wikilink_with_display_label() {
        let html = render_gfm("Go to [[notes/foo|the notes]] now.\n");
        assert!(html.contains(r#"<a href="notes/foo" class="wikilink""#));
        assert!(html.contains(">the notes</a>"));
        assert!(!html.contains(">notes/foo</a>"));
    }

    #[test]
    fn heading_text_keeps_wikilink_and_file_path_labels() {
        let result = crate::markdown::renderer::render_markdown(
            "# See [[notes/foo]] and /home/user/file.md\n",
            MarkdownOptions {
                flavor: MarkdownFlavor::Gfm,
                ..Default::default()
            },
        )
        .expect("render should succeed");

        assert_eq!(result.headings.len(), 1);
        let heading = &result.headings[0];
        assert_eq!(
            heading.text, "See notes/foo and /home/user/file.md",
            "heading label must not truncate at the links"
        );
        // The reported anchor must match the id comrak renders.
        assert!(
            result.html.contains(&format!(r#"<h1 id="{}""#, heading.anchor_id)),
            "heading id mismatch: html was {}",
            result.html
        );
    }

    #[test]
    fn renders_wikilink_with_spaces_percent_encoded() {
        let html = render_gfm("Open [[my note.md]].\n");
        assert!(html.contains(r#"<a href="my%20note.md" class="wikilink""#));
        assert!(html.contains(">my note.md</a>"));
    }

    #[test]
    fn suppresses_wikilinks_inside_code_and_links() {
        let html = render_gfm("`[[foo]]`\n\n```\n[[bar]]\n```\n\n[text [[baz]]](url)\n");
        assert!(!html.contains("class=\"wikilink\""));
        assert!(html.contains("<code"));
        assert!(html.contains("[[foo]]"));
    }

    #[test]
    fn wikilink_is_not_double_linkified_by_file_path_pass() {
        let html = render_gfm("Point to [[../docs/notes.md]].\n");
        assert_eq!(html.matches("class=\"wikilink\"").count(), 1);
        assert_eq!(html.matches(r#"<a href="#).count(), 1);
        assert!(html.contains(r#"href="../docs/notes.md""#));
    }

    #[test]
    fn renders_file_path_as_link() {
        let html = render_gfm("Open /home/user/docs/file.md now.\n");
        assert!(html.contains(r#"<a href="/home/user/docs/file.md" class="file-path-link""#));
    }

    #[test]
    fn leaves_code_and_links_untouched_by_file_path_pass() {
        let html = render_gfm("`/path/to/file` and [text](/path) and ./rel/file here.\n");
        assert!(html.contains("<code"));
        assert!(html.contains("/path/to/file"));
        assert!(html.contains(r#"href="/path">text</a>"#));
        assert_eq!(html.matches("class=\"file-path-link\"").count(), 1);
        assert!(html.contains(r#"href="./rel/file" class="file-path-link""#));
    }

    #[test]
    fn does_not_linkify_blank_wikilink_targets() {
        let html = render_gfm("Text [[ ]] stays as-is.\n");
        assert!(!html.contains("class=\"wikilink\""));
        assert!(
            html.contains("Text [[ ]] stays as-is."),
            "blank wikilink text was lost: {html}"
        );
    }

    #[test]
    fn trims_trailing_punctuation_from_file_path_links() {
        let html = render_gfm("See /a/b.txt, then /c/d.md. Done!\n");
        // The comma and period stay as plain text after the link.
        assert!(html.contains(r#"href="/a/b.txt""#), "html was: {html}");
        assert!(html.contains(r#">/a/b.txt</a>,"#), "html was: {html}");
        assert!(html.contains(r#"href="/c/d.md""#), "html was: {html}");
        assert!(html.contains(r#">/c/d.md</a>."#), "html was: {html}");
        assert!(!html.contains(r#"/a/b.txt,"#), "comma must not be linked: {html}");
    }

    #[test]
    fn does_not_double_encode_percent_escapes() {
        let html = render_gfm("See /docs/my%20file.md now.\n");
        assert!(html.contains(r#"href="/docs/my%20file.md""#), "html was: {html}");
        assert!(!html.contains("%2520"), "html was: {html}");
    }

    #[test]
    fn encodes_lone_percent_signs() {
        let html = render_gfm("See /tmp/50%off.txt now.\n");
        assert!(html.contains(r#"href="/tmp/50%25off.txt""#), "html was: {html}");
    }
}
