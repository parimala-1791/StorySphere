import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Mark, Node } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import Underline from '@tiptap/extension-underline'
import Youtube from '@tiptap/extension-youtube'
import {
  Bold,
  Code2,
  FilePlus2,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  LoaderCircle,
  PanelsTopLeft,
  Plus,
  Quote,
  Underline as UnderlineIcon,
  Video,
  X,
} from 'lucide-react'
import { prepareStoryHtml } from '../lib/storyContent.js'
import { uploadWriterImage } from '../services/storyWriter.js'

const FontSizeMark = Mark.create({
  name: 'fontSize',
  inclusive: false,
  addAttributes() {
    return {
      size: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-font-size'),
        renderHTML: (attributes) =>
          attributes.size
            ? {
                'data-font-size': attributes.size,
                style: `font-size: ${attributes.size}`,
              }
            : {},
      },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-font-size]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

const EmbeddedContent = Node.create({
  name: 'storyEmbed',
  group: 'block',
  atom: true,
  addAttributes() {
    return {
      src: { default: null },
      title: { default: 'Embedded story content' },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'iframe[data-story-embed]',
        getAttrs: (element) => ({
          src: element.getAttribute('src'),
          title: element.getAttribute('title') || 'Embedded story content',
        }),
      },
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'iframe',
      {
        ...HTMLAttributes,
        'data-story-embed': 'true',
        loading: 'lazy',
        referrerpolicy: 'strict-origin-when-cross-origin',
        allowfullscreen: '',
      },
    ]
  },
})

function ToolButton({ label, active, onClick, children }) {
  return (
    <button
      type="button"
      className={`rich-editor__tool${active ? ' is-active' : ''}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      {children}
    </button>
  )
}

function validHttpUrl(value) {
  const parsed = new URL(value)
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Please enter a valid HTTP or HTTPS URL.')
  }
  return parsed
}

function embedSource(value) {
  const url = validHttpUrl(value)
  if (url.protocol !== 'https:') {
    throw new Error('Embedded content must use a secure HTTPS URL.')
  }

  const vimeoId = url.pathname.match(/^\/(?:video\/)?(\d+)\/?$/)
  if (['vimeo.com', 'www.vimeo.com'].includes(url.hostname) && vimeoId) {
    return {
      src: `https://player.vimeo.com/video/${vimeoId[1]}`,
      title: 'Vimeo video',
    }
  }

  const spotifyPath = url.pathname.match(
    /^\/(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)\/?$/,
  )
  if (url.hostname === 'open.spotify.com' && spotifyPath) {
    return {
      src: `https://open.spotify.com/embed/${spotifyPath[1]}/${spotifyPath[2]}`,
      title: 'Spotify embed',
    }
  }

  if (['soundcloud.com', 'www.soundcloud.com'].includes(url.hostname)) {
    return {
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}`,
      title: 'SoundCloud embed',
    }
  }

  throw new Error('Use a Vimeo, Spotify, or SoundCloud URL for embedded content.')
}

export default function RichTextEditor({
  content = '',
  onChange,
  userId,
  editorRef,
}) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [imageError, setImageError] = useState('')
  const imageInputRef = useRef(null)
  const writingAreaRef = useRef(null)
  const [activeBlock, setActiveBlock] = useState(null)

  const onChangeRef = useRef(onChange)
  const [initialContent] = useState(
    () => prepareStoryHtml(content) || '<p></p>',
  )
  const lastEmittedContentRef = useRef(null)

  useLayoutEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: {
          levels: [2, 3],
        },
        link: false,
        underline: false,
      }),
      FontSizeMark,
      EmbeddedContent,
      Underline,
      Image.configure({
        allowBase64: false,
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      Youtube.configure({
        controls: true,
        nocookie: true,
        width: 640,
        height: 360,
      }),
    ],
    [],
  )

  const handleEditorUpdate = useCallback(({ editor: currentEditor }) => {
    const nextContent = currentEditor.getHTML()
    if (nextContent === lastEmittedContentRef.current) return
    lastEmittedContentRef.current = nextContent
    onChangeRef.current?.(nextContent)
  }, [])

  const editorOptions = useMemo(
    () => ({
      extensions,
      content: initialContent,
      onUpdate: handleEditorUpdate,
      editorProps: {
        attributes: {
          class: 'rich-editor__content',
          spellcheck: 'true',
          'aria-label': 'Write your story',
        },
      },
    }),
    [extensions, handleEditorUpdate, initialContent],
  )

  const editor = useEditor(editorOptions)

  const setActiveBlockFromElement = useCallback((element) => {
    const area = writingAreaRef.current
    if (!area || !element) return

    const blockRect = element.getBoundingClientRect()
    const areaRect = area.getBoundingClientRect()
    const top =
      blockRect.top -
      areaRect.top +
      area.scrollTop +
      Math.min(blockRect.height / 2, 16)
    setActiveBlock((current) =>
      current?.element === element && current.top === top
        ? current
        : { element, top },
    )
  }, [])

  const updateActiveBlockFromSelection = useCallback(() => {
    if (!editor) return

    const { $from } = editor.state.selection
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).isTextblock) {
        setActiveBlockFromElement(editor.view.nodeDOM($from.before(depth)))
        return
      }
    }
  }, [editor, setActiveBlockFromElement])

  useEffect(() => {
    if (!editor) return undefined

    const handleEditorChange = () => {
      if (!editor.isFocused) return
      requestAnimationFrame(() => {
        if (!editor.isDestroyed && editor.isFocused) {
          updateActiveBlockFromSelection()
        }
      })
    }

    editor.on('selectionUpdate', handleEditorChange)
    return () => {
      editor.off('selectionUpdate', handleEditorChange)
    }
  }, [editor, updateActiveBlockFromSelection])

  useEffect(() => {
    if (!editorRef) return undefined
    editorRef.current = editor
    return () => {
      if (editorRef.current === editor) editorRef.current = null
    }
  }, [editor, editorRef])

  if (!editor) return null

  function handleWritingAreaMouseMove(event) {
    if (event.target.closest?.('.rich-editor__plus-wrapper')) return

    const editorElement = editor.view.dom
    const hoveredBlock = event.target.closest?.('.ProseMirror > *')
    if (hoveredBlock && editorElement.contains(hoveredBlock)) {
      setActiveBlockFromElement(hoveredBlock)
      return
    }

    const blockUnderPointer = [...editorElement.children].find((block) => {
      const rect = block.getBoundingClientRect()
      return event.clientY >= rect.top - 5 && event.clientY <= rect.bottom + 5
    })
    if (blockUnderPointer) {
      setActiveBlockFromElement(blockUnderPointer)
    } else {
      setActiveBlock(null)
    }
  }

  function handleWritingAreaMouseLeave() {
    setActiveBlock(null)
    setPlusMenuOpen(false)
  }

  function handlePlusButtonClick() {
    const targetBlock = activeBlock?.element
    if (targetBlock && editor.view.dom.contains(targetBlock)) {
      const { node } = editor.view.domAtPos(editor.state.selection.from)
      if (!targetBlock.contains(node)) {
        const position = editor.view.posAtDOM(
          targetBlock,
          targetBlock.childNodes.length,
        )
        editor.chain().setTextSelection(position).focus().run()
      }
    }
    setPlusMenuOpen((open) => !open)
  }

  function insertImage(attributes) {
    editor
      .chain()
      .focus()
      .insertContent([
        { type: 'image', attrs: attributes },
        { type: 'paragraph' },
      ])
      .run()
    setPlusMenuOpen(false)
    requestAnimationFrame(updateActiveBlockFromSelection)
  }

  function insertUnsplashImage() {
    const value = window.prompt(
      'Paste a direct image URL from images.unsplash.com:',
    )
    if (!value) return

    try {
      const url = validHttpUrl(value.trim())
      if (url.protocol !== 'https:' || url.hostname !== 'images.unsplash.com') {
        throw new Error(
          'Use a direct HTTPS image URL from images.unsplash.com.',
        )
      }
      insertImage({ src: url.href, alt: 'Unsplash story image' })
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : 'Please enter a valid image URL.',
      )
    }
  }

  function insertVideo() {
    const value = window.prompt('Paste a YouTube video URL:')
    if (!value) return

    try {
      const url = validHttpUrl(value.trim())
      if (
        !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(
          url.hostname,
        )
      ) {
        throw new Error('Use a YouTube video URL.')
      }
      editor
        .chain()
        .focus()
        .setYoutubeVideo({ src: url.href })
        .insertContent({ type: 'paragraph' })
        .run()
      setPlusMenuOpen(false)
      requestAnimationFrame(updateActiveBlockFromSelection)
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : 'Please enter a valid video URL.',
      )
    }
  }

  function insertEmbed() {
    const value = window.prompt(
      'Paste a Vimeo, Spotify, or SoundCloud URL to embed:',
    )
    if (!value) return

    try {
      const attributes = embedSource(value.trim())
      editor
        .chain()
        .focus()
        .insertContent([
          { type: 'storyEmbed', attrs: attributes },
          { type: 'paragraph' },
        ])
        .run()
      setPlusMenuOpen(false)
      requestAnimationFrame(updateActiveBlockFromSelection)
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : 'Please enter a valid URL.',
      )
    }
  }

  function insertNewPart() {
    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'New part' }],
        },
        { type: 'paragraph' },
      ])
      .run()
    setPlusMenuOpen(false)
    requestAnimationFrame(updateActiveBlockFromSelection)
  }

  function insertCodeBlock() {
    editor
      .chain()
      .focus()
      .insertContent([{ type: 'codeBlock' }, { type: 'paragraph' }])
      .run()
    setPlusMenuOpen(false)
    requestAnimationFrame(updateActiveBlockFromSelection)
  }

  function handleLink() {
    const currentHref = editor.getAttributes('link').href || ''
    const value = window.prompt('Enter the link URL:', currentHref)
    if (value === null) return

    if (!value.trim()) {
      editor.chain().focus().unsetLink().run()
      return
    }

    try {
      const url = validHttpUrl(value.trim())
      editor.chain().focus().setLink({ href: url.href }).run()
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : 'Please enter a valid URL.',
      )
    }
  }

  async function handleImageUpload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setImageError('')
    setUploadingImage(true)
    try {
      const src = await uploadWriterImage(userId, file)
      insertImage({
        src,
        alt: file.name.replace(/\.[^.]+$/, ''),
      })
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : 'Inline image upload failed.',
      )
    } finally {
      setUploadingImage(false)
    }
  }

  return (
    <div className="rich-editor">
      <BubbleMenu editor={editor}>
        <div className="rich-editor__bubble" aria-label="Text formatting">
          <ToolButton
            label="Bold"
            active={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold size={16} />
          </ToolButton>
          <ToolButton
            label="Italic"
            active={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic size={16} />
          </ToolButton>
          <ToolButton
            label="Underline"
            active={editor.isActive('underline')}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon size={16} />
          </ToolButton>
          <ToolButton
            label="Link"
            active={editor.isActive('link')}
            onClick={handleLink}
          >
            <LinkIcon size={16} />
          </ToolButton>
          <select
            aria-label="Text size"
            className="rich-editor__size"
            value={editor.getAttributes('fontSize').size || ''}
            onChange={(event) => {
              const { value } = event.target
              const chain = editor.chain().focus()
              if (value) {
                chain.setMark('fontSize', { size: value }).run()
              } else {
                chain.unsetMark('fontSize').run()
              }
            }}
          >
            <option value="">Size</option>
            <option value="0.9em">Small</option>
            <option value="1em">Normal</option>
            <option value="1.25em">Large</option>
          </select>
          <span className="rich-editor__separator" />
          <ToolButton
            label="Quote"
            active={editor.isActive('blockquote')}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <Quote size={16} />
          </ToolButton>
          <ToolButton
            label="Heading 2"
            active={editor.isActive('heading', { level: 2 })}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            <Heading2 size={16} />
          </ToolButton>
          <ToolButton
            label="Heading 3"
            active={editor.isActive('heading', { level: 3 })}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
          >
            <Heading3 size={16} />
          </ToolButton>
          <ToolButton
            label="Bullet list"
            active={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List size={16} />
          </ToolButton>
          <ToolButton
            label="Numbered list"
            active={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered size={16} />
          </ToolButton>
        </div>
      </BubbleMenu>

      <div
        className="rich-editor__writing-area"
        ref={writingAreaRef}
        onMouseMove={handleWritingAreaMouseMove}
        onMouseLeave={handleWritingAreaMouseLeave}
        onFocusCapture={updateActiveBlockFromSelection}
      >
        {activeBlock && (
          <div
            className="rich-editor__plus-wrapper"
            style={{ top: `${activeBlock.top}px` }}
          >
            <button
              type="button"
              className={`rich-editor__plus${plusMenuOpen ? ' is-open' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={handlePlusButtonClick}
              aria-label="Add to this block"
              aria-expanded={plusMenuOpen}
              title="Add to this block"
            >
              {plusMenuOpen ? <X size={21} /> : <Plus size={21} />}
            </button>
            {plusMenuOpen && (
              <div className="rich-editor__insert-menu">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={uploadingImage}
                >
                  {uploadingImage ? (
                    <LoaderCircle
                      className="auth-loading__icon"
                      size={17}
                    />
                  ) : (
                    <ImagePlus size={17} />
                  )}
                  Add an image
                </button>
                <button type="button" onClick={insertUnsplashImage}>
                  <ImagePlus size={17} />
                  Add an image from Unsplash
                </button>
                <button type="button" onClick={insertVideo}>
                  <Video size={17} />
                  Add a video
                </button>
                <button type="button" onClick={insertEmbed}>
                  <PanelsTopLeft size={17} />
                  Add an embed
                </button>
                <button type="button" onClick={insertCodeBlock}>
                  <Code2 size={17} />
                  Add a new code block
                </button>
                <button type="button" onClick={insertNewPart}>
                  <FilePlus2 size={17} />
                  Add a new part
                </button>
              </div>
            )}
          </div>
        )}
        <EditorContent editor={editor} />
        <input
          ref={imageInputRef}
          accept="image/avif,image/jpeg,image/png,image/webp"
          className="visually-hidden"
          onChange={handleImageUpload}
          type="file"
        />
      </div>

      {imageError && (
        <p className="rich-editor__error" role="alert">
          {imageError}
        </p>
      )}
      {uploadingImage && (
        <p className="rich-editor__upload-status" role="status">
          <LoaderCircle className="auth-loading__icon" size={14} />
          Uploading image…
        </p>
      )}
      <p className="rich-editor__hint">
        Select text to format it. Use the + button to add story content.
      </p>
    </div>
  )
}
