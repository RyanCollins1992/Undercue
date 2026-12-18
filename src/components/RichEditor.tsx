// Rich-text editor (TipTap / ProseMirror) limited to the formatting a
// presenter script needs: bold, italic, highlight, headings, cue lines,
// bullet and numbered lists, undo/redo. Copy/paste works natively; pasted
// content is reduced to the same formatting set.

import { useImperativeHandle, forwardRef, useRef } from 'react';
import { EditorContent, useEditor, useEditorState, generateHTML, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { Icon, type IconName } from './Icon';

export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    codeBlock: false,
    horizontalRule: false,
    link: false,
    underline: false,
    strike: false,
    dropcursor: false,
  }),
  Highlight.configure({ multicolor: false }),
];

export interface RichEditorHandle {
  /** Splits content at the cursor's top-level block: [before, after]. */
  splitAtCursor(): [string, string] | null;
  focus(): void;
}

interface Props {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  large?: boolean;
  label?: string;
}

const normalise = (html: string) => (html === '<p></p>' ? '' : html);

export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor({ value, onChange, placeholder, large }, ref) {
  // always call the latest onChange (the editor keeps the options it was created with)
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const editor = useEditor({
    extensions: editorExtensions,
    content: value || '',
    editorProps: {
      attributes: { class: `rich editor-surface${large ? ' large' : ''}`, 'data-placeholder': placeholder ?? '', spellcheck: 'true' },
    },
    onUpdate: ({ editor }) => onChangeRef.current(normalise(editor.getHTML())),
    immediatelyRender: true,
  });


  useImperativeHandle(ref, () => ({
    splitAtCursor() {
      if (!editor) return null;
      const json = editor.getJSON();
      const blocks = json.content ?? [];
      const idx = editor.state.selection.$from.index(0);
      if (idx <= 0 || idx >= blocks.length) return null;
      const html = (c: typeof blocks) => normalise(generateHTML({ type: 'doc', content: c.length ? c : [{ type: 'paragraph' }] }, editorExtensions));
      return [html(blocks.slice(0, idx)), html(blocks.slice(idx))];
    },
    focus() { editor?.commands.focus('end'); },
  }), [editor]);

  if (!editor) return null;
  return (
    <div className={`rich-editor${large ? ' large' : ''}`}>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
});

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), mark: e.isActive('highlight'),
      h2: e.isActive('heading', { level: 2 }), cue: e.isActive('heading', { level: 3 }),
      ul: e.isActive('bulletList'), ol: e.isActive('orderedList'),
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
  const btn = (icon: IconName, title: string, active: boolean, run: () => void, disabled = false) => (
    <button type="button" className={`tb${active ? ' on' : ''}`} title={title} aria-label={title} aria-pressed={active}
      disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={run}>
      <Icon name={icon} size={15} />
    </button>
  );
  const c = () => editor.chain().focus();
  return (
    <div className="toolbar" role="toolbar">
      {btn('bold', 'Bold (Ctrl+B)', s.bold, () => c().toggleBold().run())}
      {btn('italic', 'Italic (Ctrl+I)', s.italic, () => c().toggleItalic().run())}
      {btn('highlight', 'Highlight important phrase (Ctrl+Shift+H)', s.mark, () => c().toggleHighlight().run())}
      <span className="tb-sep" />
      {btn('heading', 'Heading', s.h2, () => c().toggleHeading({ level: 2 }).run())}
      {btn('cue', 'Action cue — an on-screen step inside the script', s.cue, () => c().toggleHeading({ level: 3 }).run())}
      {btn('list', 'Bullet list', s.ul, () => c().toggleBulletList().run())}
      {btn('listOrdered', 'Numbered list', s.ol, () => c().toggleOrderedList().run())}
      <span className="tb-sep" />
      {btn('undo', 'Undo (Ctrl+Z)', false, () => c().undo().run(), !s.undo)}
      {btn('redo', 'Redo (Ctrl+Y)', false, () => c().redo().run(), !s.redo)}
    </div>
  );
}
