
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Eye,
  Focus,
  Globe2,
  LoaderCircle,
  MoreHorizontal,
  PencilLine,
  Redo2,
  Save,
  Send,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { BrandMark } from '../components/BrandMark.jsx'
import RichTextEditor from '../components/RichTextEditor.jsx'
import { prepareStoryHtml } from '../lib/storyContent.js'
import {
  createWriterDraft,
  deleteWriterStory,
  fetchWriterStory,
  fetchWritingOptions,
  syncWriterStoryCategories,
  syncWriterStoryTags,
  updateWriterStory,
} from '../services/storyWriter.js'

const EMPTY_LIST = []

function errorText(error) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function wordCount(value) {
  const plainText = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .trim()

  return plainText.split(/\s+/).filter(Boolean).length
}

function writerSignature(fields, categoryIds, tagIds) {
  return JSON.stringify([
    fields.title,
    fields.excerpt,
    fields.content,
    categoryIds,
    tagIds,
  ])
}

function formatDate(value) {
  if (!value) {
    return ''
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat('en', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

export function WritingPage() {
  const { slug } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [optionsAttempt, setOptionsAttempt] = useState(0)

  const [optionsResult, setOptionsResult] = useState({
    attempt: -1,
    categories: [],
    tags: [],
    error: '',
  })

  const optionsLoading = optionsResult.attempt !== optionsAttempt
  const categories = optionsLoading ? EMPTY_LIST : optionsResult.categories
  const tags = optionsLoading ? EMPTY_LIST : optionsResult.tags
  const optionsError = optionsLoading ? '' : optionsResult.error

  const [storyResult, setStoryResult] = useState({
    slug: '',
    story: null,
    error: '',
  })

  const [createdStory, setCreatedStory] = useState(null)

  const isLoadingStory = Boolean(slug) && storyResult.slug !== slug

  const story =
    slug && !isLoadingStory ? storyResult.story : slug ? null : createdStory

  const storyError = slug && !isLoadingStory ? storyResult.error : ''

  const categoryChoices = useMemo(
    () => [
      ...categories,
      ...(story?.categories || []).filter(
        (assignedCategory) =>
          !categories.some((category) => category.id === assignedCategory.id),
      ),
    ],
    [categories, story?.categories],
  )

  const [fields, setFields] = useState({
    title: '',
    excerpt: '',
    content: '',
  })

  const [selectedCategoryIds, setSelectedCategoryIds] = useState([])
  const [selectedTagIds, setSelectedTagIds] = useState([])

  const [showPreview, setShowPreview] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [subtitleExpanded, setSubtitleExpanded] = useState(false)
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [moreMenuView, setMoreMenuView] = useState('root')
  const [editorInstanceVersion, setEditorInstanceVersion] = useState(0)
  const [autoSaveStatus, setAutoSaveStatus] = useState('saved')

  const [saveMessage, setSaveMessage] = useState(
    () => location.state?.writerNotice || null,
  )

  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deletedMessage, setDeletedMessage] = useState('')

  const saveInFlightRef = useRef(false)
  const editorRef = useRef(null)
  const moreMenuRef = useRef(null)
  const lastSavedSignatureRef = useRef(writerSignature(fields, [], []))
  const lastAutoAttemptSignatureRef = useRef('')

  const wordTotal = wordCount(fields.content)

  const canSave =
    !isSaving &&
    !isDeleting &&
    !optionsLoading &&
    !optionsError &&
    !isLoadingStory

  const currentSignature = writerSignature(
    fields,
    selectedCategoryIds,
    selectedTagIds,
  )
  const currentSignatureRef = useRef(currentSignature)
  useLayoutEffect(() => {
    currentSignatureRef.current = currentSignature
  }, [currentSignature])

  useEffect(() => {
    if (!moreMenuOpen) return undefined

    function handlePointerDown(event) {
      if (!moreMenuRef.current?.contains(event.target)) {
        setMoreMenuOpen(false)
        setMoreMenuView('root')
      }
    }

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      if (moreMenuView !== 'root') {
        setMoreMenuView('root')
      } else {
        setMoreMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [moreMenuOpen, moreMenuView])

  // Load categories and tags.
  useEffect(() => {
    let active = true

    fetchWritingOptions()
      .then(({ categories: loadedCategories, tags: loadedTags }) => {
        if (active) {
          setOptionsResult({
            attempt: optionsAttempt,
            categories: loadedCategories,
            tags: loadedTags,
            error: '',
          })
        }
      })
      .catch((error) => {
        if (active) {
          setOptionsResult({
            attempt: optionsAttempt,
            categories: [],
            tags: [],
            error: errorText(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [optionsAttempt])

  // Load an existing draft or published story.
  useEffect(() => {
    if (
      !slug ||
      (storyResult.slug === slug && (storyResult.story || storyResult.error))
    ) {
      return undefined
    }

    let active = true

    fetchWriterStory(slug, user.id)
      .then((loadedStory) => {
        if (!active) {
          return
        }

        if (!loadedStory) {
          setStoryResult({
            slug,
            story: null,
            error: 'This story was not found in your writing space.',
          })
          return
        }

        setStoryResult({
          slug,
          story: loadedStory,
          error: '',
        })

        const loadedFields = {
          title: loadedStory.title,
          excerpt: loadedStory.excerpt,
          content: loadedStory.content,
        }
        setFields(loadedFields)
        setSubtitleExpanded(Boolean(loadedStory.excerpt))

        setSelectedCategoryIds(loadedStory.category_ids)
        setSelectedTagIds(loadedStory.tag_ids)
        lastSavedSignatureRef.current = writerSignature(
          loadedFields,
          loadedStory.category_ids,
          loadedStory.tag_ids,
        )
        lastAutoAttemptSignatureRef.current = ''
        setAutoSaveStatus('saved')
      })
      .catch((error) => {
        if (active) {
          setStoryResult({
            slug,
            story: null,
            error: errorText(error),
          })
        }
      })

    return () => {
      active = false
    }
  }, [slug, storyResult, user.id])

  function updateField(name, value) {
    if (fields[name] === value) return

    lastAutoAttemptSignatureRef.current = ''
    setAutoSaveStatus('pending')
    setFields((current) => ({
      ...current,
      [name]: value,
    }))

    setSaveMessage(null)
  }

  function toggleTag(tagId) {
    lastAutoAttemptSignatureRef.current = ''
    setAutoSaveStatus('pending')
    setSelectedTagIds((current) =>
      current.includes(tagId)
        ? current.filter((value) => value !== tagId)
        : [...current, tagId],
    )

    setSaveMessage(null)
  }

  function toggleCategory(categoryId) {
    lastAutoAttemptSignatureRef.current = ''
    setAutoSaveStatus('pending')
    setSelectedCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((value) => value !== categoryId)
        : [...current, categoryId],
    )

    setSaveMessage(null)
  }

  const handleSave = useCallback(async (targetStatus, { silent = false } = {}) => {
    if (saveInFlightRef.current) {
      return
    }

    const title = fields.title.trim()
    const excerpt = fields.excerpt.trim()
    const content = fields.content.trim()

    if (!title || title.length > 160) {
      setSaveMessage({
        type: 'error',
        text: 'Enter a story title using 1 to 160 characters.',
      })
      setAutoSaveStatus('error')
      return
    }

    if (excerpt.length > 500) {
      setSaveMessage({
        type: 'error',
        text: 'The story summary must be 500 characters or fewer.',
      })
      setAutoSaveStatus('error')
      return
    }

    if (targetStatus === 'published' && !content) {
      setSaveMessage({
        type: 'error',
        text: 'Add your story text before publishing.',
      })
      setAutoSaveStatus('error')
      return
    }

    const existingCategoryIds = story?.category_ids || []

    if (
      selectedCategoryIds.some(
        (categoryId) =>
          !categories.some((category) => category.id === categoryId) &&
          !existingCategoryIds.includes(categoryId),
      )
    ) {
      setSaveMessage({
        type: 'error',
        text: 'Choose active categories or keep the existing inactive assignments.',
      })
      setAutoSaveStatus('error')
      return
    }

    if (selectedTagIds.some((tagId) => !tags.some((tag) => tag.id === tagId))) {
      setSaveMessage({
        type: 'error',
        text: 'One or more selected tags are no longer available. Review your tag choices.',
      })
      setAutoSaveStatus('error')
      return
    }

    saveInFlightRef.current = true
    setAutoSaveStatus('saving')
    if (!silent) {
      setSaveMessage(null)
    }
    setIsSaving(true)

    const isNewStory = !slug
    let savedStory = story
    let storySaved = false
    const categoryIds = [...selectedCategoryIds]
    const tagIds = [...selectedTagIds]

    const values = {
      title,
      excerpt,
      content: fields.content,
      categoryIds,
    }
    const savedSignature = writerSignature(
      { title, excerpt, content: fields.content },
      categoryIds,
      tagIds,
    )
    try {
      if (!savedStory) {
        savedStory = await createWriterDraft(user.id, values)
        storySaved = true
        setCreatedStory(savedStory)
      }

      const nextCoverPath = savedStory.cover_path || story?.cover_path || null

      if (story) {
        savedStory = await updateWriterStory(savedStory.id, user.id, {
          ...values,
          status: targetStatus,
          coverPath: nextCoverPath,
        })

        storySaved = true

        if (isNewStory) {
          setCreatedStory(savedStory)
        } else {
          savedStory = {
            ...savedStory,
            categories: story.categories,
            category_ids: story.category_ids,
          }

          setStoryResult({
            slug: savedStory.slug,
            story: savedStory,
            error: '',
          })
        }
      }

      await syncWriterStoryCategories(savedStory.id, categoryIds)

      savedStory = {
        ...savedStory,
        category_id: categoryIds[0] || null,
        category_ids: categoryIds,
        categories: categoryChoices.filter((category) =>
          categoryIds.includes(category.id),
        ),
      }

      if (isNewStory) {
        setCreatedStory(savedStory)
      } else {
        setStoryResult({
          slug: savedStory.slug,
          story: savedStory,
          error: '',
        })
      }

      await syncWriterStoryTags(savedStory.id, tagIds)

      if (isNewStory && targetStatus === 'published') {
        savedStory = await updateWriterStory(savedStory.id, user.id, {
          ...values,
          status: 'published',
          coverPath: nextCoverPath,
        })

        storySaved = true
        setCreatedStory(savedStory)
      }

      if (isNewStory) {
        setCreatedStory(savedStory)

        setStoryResult({
          slug: savedStory.slug,
          story: savedStory,
          error: '',
        })
      }

      const notice = {
        type: 'success',
        text: targetStatus === 'published'
          ? 'Your story is published.'
          : 'Your draft is saved.',
      }

      lastSavedSignatureRef.current = savedSignature
      lastAutoAttemptSignatureRef.current = ''
      setAutoSaveStatus(
        currentSignatureRef.current === savedSignature ? 'saved' : 'pending',
      )
      if (!silent) {
        setSaveMessage(notice)
      } else {
        setSaveMessage(null)
      }

      if (isNewStory) {
        navigate(`/write/${savedStory.slug}`, {
          replace: true,
          state: silent ? null : { writerNotice: notice },
        })
      }
    } catch (error) {
      const message = errorText(error)
      lastAutoAttemptSignatureRef.current = savedSignature
      setAutoSaveStatus(
        currentSignatureRef.current === savedSignature ? 'error' : 'pending',
      )
      setSaveMessage({
        type: 'error',
        text: storySaved
          ? `Your story record was saved, but the remaining save steps failed: ${message}`
          : message,
      })

      if (isNewStory && storySaved && savedStory) {
        setCreatedStory(savedStory)
      }
    } finally {
      saveInFlightRef.current = false
      setIsSaving(false)
    }
  }, [
    categories,
    categoryChoices,
    fields,
    navigate,
    selectedCategoryIds,
    selectedTagIds,
    slug,
    story,
    tags,
    user.id,
  ])

  useEffect(() => {
    if (
      optionsLoading ||
      optionsError ||
      isLoadingStory ||
      isDeleting ||
      deletedMessage ||
      currentSignature === lastSavedSignatureRef.current ||
      currentSignature === lastAutoAttemptSignatureRef.current
    ) {
      return undefined
    }

    if (isSaving) {
      return undefined
    }

    if (!fields.title.trim()) {
      return undefined
    }

    const timeout = window.setTimeout(() => {
      if (
        saveInFlightRef.current ||
        currentSignatureRef.current !== currentSignature ||
        currentSignature === lastSavedSignatureRef.current
      ) {
        return
      }
      lastAutoAttemptSignatureRef.current = currentSignature
      void handleSave(story?.status === 'published' ? 'published' : 'draft', {
        silent: true,
      })
    }, 1200)

    return () => window.clearTimeout(timeout)
  }, [
    currentSignature,
    deletedMessage,
    fields.title,
    handleSave,
    isDeleting,
    isLoadingStory,
    isSaving,
    optionsError,
    optionsLoading,
    story?.status,
  ])

  async function handleDelete() {
    if (
      !story ||
      !window.confirm(
        'Delete this story permanently? This cannot be undone.',
      )
    ) {
      return
    }

    setIsDeleting(true)
    setSaveMessage(null)

    try {
      const cleanupWarning = await deleteWriterStory(story, user.id)

      setDeletedMessage(
        cleanupWarning || 'Your story was deleted.',
      )
    } catch (error) {
      setSaveMessage({
        type: 'error',
        text: errorText(error),
      })
    } finally {
      setIsDeleting(false)
    }
  }

  function startAnotherStory() {
    setCreatedStory(null)

    setStoryResult({
      slug: '',
      story: null,
      error: '',
    })

    setFields({
      title: '',
      excerpt: '',
      content: '',
    })

    setSelectedCategoryIds([])
    setSelectedTagIds([])

    lastSavedSignatureRef.current = writerSignature(
      { title: '', excerpt: '', content: '' },
      [],
      [],
    )
    lastAutoAttemptSignatureRef.current = ''

    setSaveMessage(null)
    setDeletedMessage('')
    setShowPreview(false)
    setFocusMode(false)
    setSubtitleExpanded(false)
    setCategoryPanelOpen(false)
    setMoreMenuOpen(false)
    setMoreMenuView('root')
    setEditorInstanceVersion((version) => version + 1)
    setAutoSaveStatus('saved')
  }

  if (optionsLoading || isLoadingStory) {
    return (
      <div aria-busy="true" className="auth-loading writing-loading">
        <LoaderCircle
          aria-hidden="true"
          className="auth-loading__icon"
          size={24}
        />

        <span>
          {isLoadingStory
            ? 'Opening your draft…'
            : 'Preparing your writing space…'}
        </span>
      </div>
    )
  }

  if (storyError) {
    return (
      <section className="writing-state" role="alert">
        <p className="eyebrow">
          <span className="eyebrow__rule" />
          Your writing space
        </p>

        <h1>We could not open this story.</h1>
        <p>{storyError}</p>

        <Link
          className="button button--outline"
          onClick={startAnotherStory}
          to="/write"
        >
          Start a new story
        </Link>
      </section>
    )
  }

  if (deletedMessage) {
    return (
      <section
        className="writing-state writing-state--success"
        role="status"
      >
        <p className="eyebrow">
          <span className="eyebrow__rule" />
          Your writing space
        </p>

        <h1>Your story has been removed.</h1>
        <p>{deletedMessage}</p>

        <div className="writing-state__actions">
          <Link
            className="button"
            onClick={startAnotherStory}
            to="/write"
          >
            Start another story
          </Link>

          <Link className="text-link" to="/explore">
            Explore stories <ArrowUpRight aria-hidden="true" size={15} />
          </Link>
        </div>
      </section>
    )
  }

  if (optionsError) {
    return (
      <section className="writing-state" role="alert">
        <p className="eyebrow">
          <span className="eyebrow__rule" />
          Your writing space
        </p>

        <h1>Writing options are unavailable.</h1>
        <p>{optionsError}</p>

        <button
          className="button button--outline"
          onClick={() => setOptionsAttempt((attempt) => attempt + 1)}
          type="button"
        >
          Try again
        </button>
      </section>
    )
  }

  const published = story?.status === 'published'

  return (
    <section className={`writing-page${focusMode ? ' writing-page--focus' : ''}`}>
      <header aria-label="Story editor navigation" className="writer-topbar">
        <Link aria-label="Story Sphere home" className="writer-topbar__brand" to="/">
          <BrandMark />
        </Link>

        <div
          aria-live="polite"
          className={`writer-topbar__save writer-topbar__save--${autoSaveStatus}`}
          role="status"
        >
          {autoSaveStatus === 'saving' ? (
            <LoaderCircle aria-hidden="true" className="auth-loading__icon" size={15} />
          ) : autoSaveStatus === 'pending' || autoSaveStatus === 'idle' ? (
            <Clock3 aria-hidden="true" size={15} />
          ) : (
            <Check aria-hidden="true" size={15} />
          )}
          {autoSaveStatus === 'saved'
            ? 'Saved'
            : autoSaveStatus === 'pending'
              ? 'Unsaved changes'
              : autoSaveStatus === 'saving'
                ? 'Saving...'
                : autoSaveStatus === 'error'
                  ? 'Save failed'
                  : 'Add a title to save'}
        </div>

        <div className="writer-topbar__actions">
          <div className="writer-topbar__history" aria-label="History">
            <button
              aria-label="Undo"
              className="writer-topbar__icon"
              onClick={() => editorRef.current?.chain().focus().undo().run()}
              title="Undo"
              type="button"
            >
              <Undo2 aria-hidden="true" size={17} />
            </button>
            <button
              aria-label="Redo"
              className="writer-topbar__icon"
              onClick={() => editorRef.current?.chain().focus().redo().run()}
              title="Redo"
              type="button"
            >
              <Redo2 aria-hidden="true" size={17} />
            </button>
          </div>
          <button
            aria-label={focusMode ? 'Exit focus mode' : 'Focus mode'}
            aria-pressed={focusMode}
            className={`writer-topbar__icon${focusMode ? ' is-active' : ''}`}
            onClick={() => setFocusMode((active) => !active)}
            title={focusMode ? 'Exit focus mode' : 'Focus mode'}
            type="button"
          >
            <Focus aria-hidden="true" size={17} />
          </button>
          <button
            aria-pressed={showPreview}
            className={`writer-topbar__preview${showPreview ? ' is-active' : ''}`}
            onClick={() => setShowPreview((preview) => !preview)}
            type="button"
          >
            <Eye aria-hidden="true" size={16} />
            {showPreview ? 'Write' : 'Preview'}
          </button>

          <div className="writer-menu" ref={moreMenuRef}>
            <button
              aria-label="More story settings"
              aria-expanded={moreMenuOpen}
              aria-haspopup="dialog"
              className={`writer-topbar__icon${moreMenuOpen ? ' is-active' : ''}`}
              onClick={() => {
                setMoreMenuOpen((open) => !open)
                setMoreMenuView('root')
              }}
              title="More story settings"
              type="button"
            >
              <MoreHorizontal aria-hidden="true" size={19} />
            </button>
            {moreMenuOpen && (
              <div
                aria-label="Story settings"
                className="writer-menu__popover"
                role="dialog"
              >
                {moreMenuView === 'root' ? (
                  <div className="writer-menu__items">
                    <button
                      onClick={() => setMoreMenuView('tags')}
                      type="button"
                    >
                      <Tag aria-hidden="true" size={16} />
                      <span>Story tags</span>
                      {selectedTagIds.length > 0 && (
                        <span className="writing-editor__count">
                          {selectedTagIds.length}
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => setMoreMenuView('visibility')}
                      type="button"
                    >
                      <Globe2 aria-hidden="true" size={16} />
                      <span>Visibility settings</span>
                    </button>
                    <button
                      className="writer-menu__delete"
                      disabled={!story || isDeleting || isSaving}
                      onClick={() => {
                        setMoreMenuOpen(false)
                        void handleDelete()
                      }}
                      type="button"
                    >
                      {isDeleting ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="auth-loading__icon"
                          size={16}
                        />
                      ) : (
                        <Trash2 aria-hidden="true" size={16} />
                      )}
                      <span>Delete story</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="writer-menu__heading">
                      <button
                        aria-label="Back to story settings"
                        onClick={() => setMoreMenuView('root')}
                        type="button"
                      >
                        <ArrowLeft aria-hidden="true" size={15} />
                      </button>
                      <strong>
                        {moreMenuView === 'tags' ? 'Story tags' : 'Visibility'}
                      </strong>
                    </div>
                    {moreMenuView === 'tags' ? (
                      <fieldset className="writing-tags writer-menu__tags">
                        <legend className="visually-hidden">Story tags</legend>
                        {tags.length > 0 ? (
                          <div className="writing-tags__list">
                            {tags.map((tag) => (
                              <label
                                className={`writing-tag${
                                  selectedTagIds.includes(tag.id)
                                    ? ' writing-tag--selected'
                                    : ''
                                }`}
                                key={tag.id}
                              >
                                <input
                                  checked={selectedTagIds.includes(tag.id)}
                                  onChange={() => toggleTag(tag.id)}
                                  type="checkbox"
                                />
                                {tag.name}
                              </label>
                            ))}
                          </div>
                        ) : (
                          <span className="writing-settings__empty">
                            No tags are currently available.
                          </span>
                        )}
                      </fieldset>
                    ) : (
                      <div className="writer-menu__visibility">
                        <span className="writing-settings__label">Current status</span>
                        <strong>{published ? 'Published' : 'Draft'}</strong>
                        <p>
                          {published
                            ? 'This story is visible to the community.'
                            : 'Drafts are private until you publish.'}
                        </p>
                        {published && (
                          <button
                            className="writing-settings__action"
                            disabled={!canSave}
                            onClick={() => {
                              setMoreMenuOpen(false)
                              void handleSave('draft')
                            }}
                            type="button"
                          >
                            Save as draft
                          </button>
                        )}
                        {published && (
                          <Link
                            className="writing-settings__link"
                            to={`/story/${story.slug}`}
                          >
                            View published story
                            <ArrowUpRight aria-hidden="true" size={14} />
                          </Link>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="writer-topbar__publish-actions">
            <button
              className="writer-topbar__draft"
              disabled={!canSave}
              onClick={() => handleSave('draft')}
              type="button"
            >
              <Save aria-hidden="true" size={15} />
              Save as draft
            </button>
            <button
              className="button button--small writer-topbar__publish"
              disabled={!canSave}
              onClick={() => handleSave('published')}
              type="button"
            >
              <Send aria-hidden="true" size={15} />
              {published ? 'Publish changes' : 'Publish'}
            </button>
          </div>
        </div>
      </header>

      <div className="writing-canvas">
        <article
          aria-label="Story preview"
          className="writing-preview"
          hidden={!showPreview}
        >
            {selectedCategoryIds.length > 0 && (
              <div className="writing-preview__categories">
                {selectedCategoryIds.map((categoryId) => (
                  <span className="writing-preview__category" key={categoryId}>
                    {categoryChoices.find((category) => category.id === categoryId)?.name ||
                      'Unavailable category'}
                  </span>
                ))}
              </div>
            )}
            <h1>{fields.title || 'Untitled story'}</h1>
            {fields.excerpt && (
              <p className="writing-preview__excerpt">{fields.excerpt}</p>
            )}
            <div className="writing-preview__meta">
              {user.user_metadata?.full_name || 'Your name'}
              {story?.published_at && ` · ${formatDate(story.published_at)}`}
              {` · ${Math.max(1, Math.ceil(wordTotal / 220))} min read`}
            </div>
            {fields.content ? (
              <div
                className="writing-preview__content"
                dangerouslySetInnerHTML={{ __html: prepareStoryHtml(fields.content) }}
              />
            ) : (
              <p className="writing-preview__empty">Your story text will appear here.</p>
            )}
            {selectedTagIds.length > 0 && (
              <ul aria-label="Selected story tags" className="writing-preview__tags">
                {tags
                  .filter((tag) => selectedTagIds.includes(tag.id))
                  .map((tag) => <li key={tag.id}>#{tag.name}</li>)}
              </ul>
            )}
        </article>

        <form
          className="writing-editor"
          hidden={showPreview}
          onSubmit={(event) => event.preventDefault()}
        >
            <div className="writing-editor__fields">
                <section className="writing-details" aria-label="Story details">
                  <p className="writing-details__eyebrow">
                    {published ? 'Published story' : 'New story'}
                  </p>
                  <div className="form-field writing-details__title">
                    <label className="visually-hidden" htmlFor="story-title">
                      Story title
                    </label>
                    <input
                      autoComplete="off"
                      id="story-title"
                      maxLength={160}
                      onChange={(event) => updateField('title', event.target.value)}
                      placeholder="Title"
                      value={fields.title}
                    />
                    <span className="form-field__hint">{fields.title.length}/160</span>
                  </div>
                  {subtitleExpanded ? (
                    <div className="writing-editor__subtitle">
                      <div className="form-field writing-details__description">
                        <label className="visually-hidden" htmlFor="story-excerpt">
                          Short description
                        </label>
                        <textarea
                          aria-label="Story subtitle"
                          id="story-excerpt"
                          maxLength={500}
                          onChange={(event) => updateField('excerpt', event.target.value)}
                          placeholder="Add a short subtitle"
                          rows={2}
                          value={fields.excerpt}
                        />
                        <span className="form-field__hint">
                          {fields.excerpt.length}/500
                        </span>
                      </div>
                      <button
                        aria-label="Hide subtitle field"
                        className="writing-editor__subtitle-close"
                        onClick={() => setSubtitleExpanded(false)}
                        type="button"
                      >
                        <X aria-hidden="true" size={16} />
                      </button>
                    </div>
                  ) : (
                    <button
                      className="writing-editor__add-subtitle"
                      onClick={() => setSubtitleExpanded(true)}
                      type="button"
                    >
                      <span aria-hidden="true">
                        {fields.excerpt ? <PencilLine size={13} /> : '+'}
                      </span>
                      {fields.excerpt ? 'Edit subtitle' : 'Add a subtitle'}
                    </button>
                  )}

                  <div className="writing-editor__story-tools">
                    <button
                      aria-expanded={categoryPanelOpen}
                      aria-controls="story-categories-panel"
                      className={`writing-editor__panel-trigger${
                        categoryPanelOpen ? ' is-open' : ''
                      }`}
                      onClick={() => {
                        setCategoryPanelOpen((open) => !open)
                      }}
                      type="button"
                    >
                      <Tag aria-hidden="true" size={15} />
                      Add categories
                      {selectedCategoryIds.length > 0 && (
                        <span className="writing-editor__count">
                          {selectedCategoryIds.length}
                        </span>
                      )}
                      <ChevronDown
                        aria-hidden="true"
                        className="writing-editor__chevron"
                        size={15}
                      />
                    </button>
                  </div>

                  {selectedCategoryIds.length > 0 && (
                    <div
                      aria-label="Selected categories"
                      className="writing-editor__selected-categories"
                    >
                      {selectedCategoryIds.map((categoryId) => {
                        const category = categoryChoices.find(
                          (choice) => choice.id === categoryId,
                        )
                        if (!category) return null

                        return (
                          <span className="writing-editor__category-chip" key={categoryId}>
                            {category.name}
                            <button
                              aria-label={`Remove ${category.name} category`}
                              onClick={() => toggleCategory(categoryId)}
                              type="button"
                            >
                              <X aria-hidden="true" size={13} />
                            </button>
                          </span>
                        )
                      })}
                    </div>
                  )}

                  <div
                    id="story-categories-panel"
                    aria-hidden={!categoryPanelOpen}
                    className={`writing-disclosure writing-disclosure--categories${
                      categoryPanelOpen ? ' is-open' : ''
                    }`}
                    inert={!categoryPanelOpen}
                  >
                    <div className="writing-disclosure__inner">
                      <fieldset className="writing-tags writing-categories">
                        <legend>Choose categories</legend>
                        <p>Select any categories that fit your story.</p>
                        <div className="writing-tags__list">
                          {categoryChoices.map((category) => (
                            <label
                              className={`writing-tag${
                                selectedCategoryIds.includes(category.id)
                                  ? ' writing-tag--selected'
                                  : ''
                              }`}
                              key={category.id}
                            >
                              <input
                                checked={selectedCategoryIds.includes(category.id)}
                                onChange={() => toggleCategory(category.id)}
                                type="checkbox"
                              />
                              {category.name}
                              {!category.is_active && (
                                <span className="writing-category-inactive">
                                  Inactive
                                </span>
                              )}
                            </label>
                          ))}
                          {categoryChoices.length === 0 && (
                            <span className="writing-settings__empty">
                              No categories are currently available.
                            </span>
                          )}
                        </div>
                        <div className="writing-categories__footer">
                          <span>{selectedCategoryIds.length} selected</span>
                          <button
                            className="writing-categories__done"
                            onClick={() => setCategoryPanelOpen(false)}
                            type="button"
                          >
                            Done
                          </button>
                        </div>
                      </fieldset>
                    </div>
                  </div>

                </section>

                <div className="form-field writing-editor__body">
                  <div className="writing-editor__body-heading">
                    <span>Your story</span>
                    <span>
                      {wordTotal} words · {Math.max(1, Math.ceil(wordTotal / 220))} min read
                    </span>
                  </div>
                  <RichTextEditor
                    key={editorInstanceVersion}
                    content={fields.content}
                    editorRef={editorRef}
                    onChange={(value) => updateField('content', value)}
                    userId={user.id}
                  />
                </div>
            </div>
        </form>

        {saveMessage && (
          <div
            className={`form-message${
              saveMessage.type === 'error'
                ? ' form-message--error'
                : ' form-message--success'
            } writing-feedback`}
            role={saveMessage.type === 'error' ? 'alert' : 'status'}
          >
            {saveMessage.type === 'success' && <Check aria-hidden="true" size={16} />}
            {saveMessage.text}
          </div>
        )}

        <footer className="writing-footer">
          {story?.updated_at && (
            <div className="writing-footer__stats">
              <span>Last edited {formatDate(story.updated_at)}</span>
            </div>
          )}
          <div className="writing-footer__actions">
            <Link
              className="writing-back-link"
              to={published ? `/story/${story.slug}` : '/explore'}
            >
              <ArrowLeft aria-hidden="true" size={15} />
              {published ? 'Back to story' : 'Back to Explore'}
            </Link>
          </div>
        </footer>
      </div>
    </section>
  )
}
