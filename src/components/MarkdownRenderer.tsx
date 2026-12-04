import React from 'react';

interface MarkdownRendererProps {
  markdown: string;
  onNavigate?: (path: string) => void;
}

function renderInline(
  text: string,
  onNavigate?: (path: string) => void,
): React.ReactNode[] {
  const tokens = text.split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|_[^_]+_)/g);
  return tokens.map((token, idx) => {
    if (!token) return null;
    if (token.startsWith('`') && token.endsWith('`')) {
      return <code key={idx}>{token.slice(1, -1)}</code>;
    }
    if (token.startsWith('**') && token.endsWith('**')) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('_') && token.endsWith('_')) {
      return <span key={idx}>{token.slice(1, -1)}</span>;
    }
    const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, target] = linkMatch;
      const route = target.includes(':') ? target.split(':').slice(1).join(':') : '';
      return (
        <button
          key={idx}
          type="button"
          className="btn btn-sm"
          style={{ height: 24, padding: '0 8px', fontSize: 12 }}
          onClick={() => onNavigate?.(route)}
        >
          {label}
        </button>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  markdown,
  onNavigate,
}) => {
  const lines = markdown.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    if (line.startsWith('# ')) {
      elements.push(<h1 key={`h1-${i}`}>{renderInline(line.slice(2), onNavigate)}</h1>);
      i++;
      continue;
    }

    if (line.startsWith('## ')) {
      elements.push(<h2 key={`h2-${i}`}>{renderInline(line.slice(3), onNavigate)}</h2>);
      i++;
      continue;
    }

    if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|---')) {
      const headers = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(
          lines[i]
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim()),
        );
        i++;
      }
      elements.push(
        <div key={`tbl-${i}`} className="table-wrap" style={{ marginBottom: 14 }}>
          <table>
            <thead>
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx}>{renderInline(h, onNavigate)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{renderInline(cell, onNavigate)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.startsWith('- ') || /^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].trim().startsWith('- ') || /^\d+\.\s/.test(lines[i].trim()))
      ) {
        items.push(lines[i].trim().replace(/^(-\s+|\d+\.\s+)/, ''));
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} style={{ margin: '0 0 12px', paddingLeft: 20 }}>
          {items.map((item, idx) => (
            <li key={idx} style={{ marginBottom: 4 }}>
              {renderInline(item, onNavigate)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    elements.push(<p key={`p-${i}`}>{renderInline(line, onNavigate)}</p>);
    i++;
  }

  return <div className="markdown-view">{elements}</div>;
};
