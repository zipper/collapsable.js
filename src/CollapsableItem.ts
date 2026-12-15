import { Collapsable, CollapsableEvent } from './Collapsable'
import { AttributeSnapshot, getUid } from './utils'

type CollapsableItemAction = 'expand' | 'collapse'
type CollapsableItemEvents =
	| 'expand.collapsable'
	| 'collapse.collapsable'
	| 'expanded.collapsable'
	| 'collapsed.collapsable'
	| 'destroy.collapsable'

type ListenersMapItem = {
	element: HTMLElement
	eventName: string
	listener: EventListener
}

type CollapsableElementListeners = {
	eventName: CollapsableItemEvents
	listener: (event: CollapsableEvent) => void
}

export interface HTMLCollapsableItem extends HTMLElement {
	collapsableItem: CollapsableItem
}

export class CollapsableItem {
	public readonly collapsable: Collapsable

	public readonly id: string

	public readonly element: HTMLCollapsableItem
	public readonly controlElements: HTMLElement[]
	public readonly controlInteractiveElements: HTMLElement[]
	public readonly boxElements: HTMLElement[]

	public readonly media: MediaQueryList | null = null

	private _isExpanded = true

	private listenersMap: ListenersMapItem[] = []

	private originalAttributes = new AttributeSnapshot()

	public constructor(collapsable: Collapsable, element: HTMLElement) {
		this.collapsable = collapsable

		this.id = element.id || getUid()

		const controlElements = element.querySelectorAll<HTMLElement>(collapsable.options.control)
		const boxElements = element.querySelectorAll<HTMLElement>(collapsable.options.box)

		if (!boxElements.length) {
			throw new Error(`Collapsable: Missing control or box element.'`)
		}

		this.element = element as HTMLCollapsableItem

		const mediaString = element.dataset.collapsableMediaQuery
		if (mediaString) {
			this.media = window.matchMedia(mediaString)
			this.media.addEventListener('change', this.handleMediaChange.bind(this))
		}

		this.controlElements = Array.from(controlElements)
		this.controlInteractiveElements = []
		this.boxElements = Array.from(boxElements)

		if (!this.media || this.media.matches) {
			this.initialize()
		}

		this.element.collapsableItem = this
	}

	private prepareDOM() {
		const { options } = this.collapsable

		if (!this.element.id) {
			this.element.id = this.id
		}

		const ariaControlsAttr: string[] = []
		this.boxElements.forEach((box, index) => {
			const boxItemId = box.id || `${this.element.id}-ca-box-${index}`

			box.id = boxItemId

			ariaControlsAttr.push(boxItemId)

			// Snapshot before any modification (hidden/aria-hidden are set later in handleExpandCollapse).
			this.originalAttributes.remember(box, 'hidden')
			this.originalAttributes.remember(box, 'aria-hidden')
		})

		this.controlElements.forEach((control) => {
			let interactiveElement

			const tagName = control.tagName.toLowerCase()

			if (tagName === 'button' || tagName === 'a') {
				interactiveElement = control
			} else if ((interactiveElement = control.querySelector<HTMLElement>('button, a'))) {
				// noop
			} else {
				interactiveElement = document.createElement('button')
				interactiveElement.type = 'button'
				interactiveElement.dataset.caCreated = 'true'
				interactiveElement.innerHTML = control.innerHTML
				control.replaceChildren(interactiveElement)
			}

			interactiveElement.classList.add(options.classNames.interactiveElement)

			this.originalAttributes.remember(interactiveElement, 'aria-controls')
			interactiveElement.setAttribute('aria-controls', ariaControlsAttr.join(' '))

			// aria-expanded is set later in handleExpandCollapse, snapshot it now.
			this.originalAttributes.remember(interactiveElement, 'aria-expanded')

			if (interactiveElement.tagName.toLowerCase() === 'a') {
				this.originalAttributes.remember(interactiveElement, 'role')
				interactiveElement.setAttribute('role', 'button')
			}

			if (interactiveElement.getAttribute('href') === '#') {
				interactiveElement.setAttribute('href', `#${this.element.id}`)
			}

			this.controlInteractiveElements.push(interactiveElement)
		})
	}

	private addHandlers(): void {
		const { options } = this.collapsable
		const collapsableElement = this.element
		const interactiveElementsListener = (event: CustomEvent) => {
			const passEvent = event.detail.collapsableEvent ?? event

			if (options.preventDefault) {
				event.preventDefault()
			}

			if (this._isExpanded) {
				this.collapse(passEvent, null, false)
			} else {
				this.expand(passEvent, null, false)
			}
		}
		const collapsableListeners: CollapsableElementListeners[] = [
			{
				eventName: 'expand.collapsable',
				listener: (event: CollapsableEvent) => {
					if (event.target !== collapsableElement) {
						return
					}
					this.boxElements.forEach((box) => (box.dataset.collapsableState = 'expanding'))
				}
			},
			{
				eventName: 'collapse.collapsable',
				listener: (event: CollapsableEvent) => {
					if (event.target !== collapsableElement) {
						return
					}
					this.boxElements.forEach((box) => (box.dataset.collapsableState = 'collapsing'))
				}
			},
			{
				eventName: 'expanded.collapsable',
				listener: (event: CollapsableEvent) => {
					if (event.target !== collapsableElement) {
						return
					}
					this.boxElements.forEach((box) => delete box.dataset.collapsableState)
				}
			},
			{
				eventName: 'collapsed.collapsable',
				listener: (event: CollapsableEvent) => {
					if (event.target !== collapsableElement) {
						return
					}
					this.boxElements.forEach((box) => delete box.dataset.collapsableState)
				}
			}
		]

		this.controlInteractiveElements.forEach((link) => {
			this.addCollapsableEventListener({
				element: link,
				eventName: options.event,
				listener: interactiveElementsListener as EventListener
			})
		})

		collapsableListeners.forEach((collapsableListener) => {
			this.addCollapsableEventListener({
				element: this.element,
				eventName: collapsableListener.eventName,
				listener: collapsableListener.listener as EventListener
			})
		})
	}

	private addCollapsableEventListener(item: ListenersMapItem): void {
		item.element.addEventListener(item.eventName, item.listener)
		this.listenersMap.push(item)
	}

	/**
	 * Handling common parts of expanding and collapsing
	 */
	private handleExpandCollapse(action: CollapsableItemAction, collapsableEvent: any, data: any): boolean {
		if (this.media && !this.media.matches) {
			return false
		}

		const { options } = this.collapsable
		let eventName: CollapsableItemEvents = 'expanded.collapsable'
		let addClass = options.classNames.expanded
		let removeClass = options.classNames.collapsed

		if (action === 'collapse') {
			eventName = 'collapsed.collapsable'
			addClass = options.classNames.collapsed
			removeClass = options.classNames.expanded
		}

		const finishedEvent: CollapsableEvent = new CustomEvent(eventName, {
			bubbles: true,
			detail: {
				data,
				collapsableEvent
			}
		})

		this._isExpanded = action === 'expand'

		const extLinks = this.collapsable.getExtLinkById(this.id)
		extLinks.forEach((extLink) => extLink.toggleClass())

		this.controlInteractiveElements.forEach((link) => link.setAttribute('aria-expanded', String(action === 'expand')))

		if (action === 'collapse' && options.focusOnCollapse) {
			this.moveFocusOutOfBoxes(collapsableEvent)
		}

		this.boxElements.forEach((box) => {
			box.setAttribute('aria-hidden', String(action !== 'expand'))

			if (action === 'collapse') {
				box.setAttribute('hidden', 'true')
			} else {
				box.removeAttribute('hidden')
			}
		})

		this.element.classList.remove(removeClass)
		this.element.classList.add(addClass)

		// Defer getAnimations to allow styles/layout to flush
		requestAnimationFrame(() => {
			const animations: Animation[] = []
			this.boxElements.forEach((box) => {
				animations.push(
					...box.getAnimations({
						subtree: this.collapsable.options.eventDelayGetAnimationsWithSubtree
					})
				)
			})

			if (animations.length === 0) {
				this.element.dispatchEvent(finishedEvent)
			} else {
				this.waitForAnimationsWithTimeout(animations)
					.then(() => {
						this.element.dispatchEvent(finishedEvent)
					})
					.catch(() => {
						// For example `AbortError` when animations has been canceled, for example when collapsed before
						// expanding finishes. In that case, the `finishedEvent` is not dispatched.
					})
			}
		})

		return true
	}

	/**
	 * Moves the focus out of the boxes before they are hidden. The element which triggered collapsing is preferred,
	 * even if it belongs to another item (e.g. a tab of an accordion expanding another item), then the first visible
	 * control and external link outside the boxes. If there is none, the focus is just removed.
	 */
	private moveFocusOutOfBoxes(collapsableEvent: any): void {
		const activeElement = document.activeElement

		if (!(activeElement instanceof HTMLElement) || !this.isInBoxes(activeElement)) {
			return
		}

		const eventTarget: unknown = collapsableEvent?.target
		const trigger =
			eventTarget instanceof Element ? eventTarget.closest<HTMLElement>('a[href], button, [tabindex]') : null
		const extLinkElements = this.collapsable.getExtLinkById(this.id).map((extLink) => extLink.extLink)
		const candidates = [trigger, ...this.controlInteractiveElements, ...extLinkElements].filter(
			(element): element is HTMLElement =>
				element !== null && !this.isInBoxes(element) && element.getClientRects().length > 0
		)
		const target = candidates[0]

		if (target) {
			target.focus({ preventScroll: true })
		} else {
			activeElement.blur()
		}
	}

	private isInBoxes(element: Element): boolean {
		return this.boxElements.some((box) => box.contains(element))
	}

	private waitForAnimationsWithTimeout(animations: Animation[]): Promise<void | Animation[]> {
		const animationsPromise = Promise.all(animations.map((animation) => animation.finished))

		if (this.collapsable.options.eventDelayTimeout === undefined) {
			return animationsPromise
		}

		const timeoutPromise = new Promise<void>((resolve) =>
			setTimeout(resolve, this.collapsable.options.eventDelayTimeout)
		)

		return Promise.race([animationsPromise, timeoutPromise])
	}

	public expand(collapsableEvent: any, data: any, force: boolean): boolean {
		// When media query doesn't match, we don't want to expand nor collapse the item.
		// If the item is already expanded, return, unless it is initialisation, where the item is considered expanded
		// by default, but may not have all its attributes set.
		if ((this.media && !this.media.matches) || (this.isExpanded && collapsableEvent.type !== 'init.collapsable')) {
			return false
		}

		const { options } = this.collapsable
		const expandedItem = this.collapsable.getExpanded()

		// This allows us to collapse expanded item even if there might be collapseAll === false option
		this.collapsable.promiseOpen = true

		// If `accordion`, we have to collapse a previously opened item (if different from the current item) before
		// expanding; if the opened item hasn't collapsed, we can't continue
		if (
			options.accordion &&
			expandedItem.length &&
			this !== expandedItem[0] &&
			!expandedItem[0].collapse(collapsableEvent, data, force)
		) {
			this.collapsable.promiseOpen = false
			return false
		}

		this.collapsable.promiseOpen = false

		const event = new CustomEvent('expand.collapsable', {
			bubbles: true,
			cancelable: true,
			detail: {
				data,
				collapsableEvent
			}
		})
		this.element.dispatchEvent(event)

		if (event.defaultPrevented && !force) {
			// collapsableAll === false && accordion === true -> if the box has not opened, we must make sure something
			// remained open, therefore we force-open previously opened box (options.accordion === true means we tried
			// to collapse something), simulating it has never closed in first place
			if (!options.collapsableAll && options.accordion) {
				expandedItem[0].expand(collapsableEvent, data, true)
			}

			return false
		}

		return this.handleExpandCollapse('expand', collapsableEvent, data)
	}

	public collapse(collapsableEvent: any, data: any, force: boolean): boolean {
		const { options } = this.collapsable

		// If the item is not expanded, or if we can't collapse all & we are not promised to open something & there is
		// only one opened box, we can't continue.
		if (
			!this.isExpanded ||
			(!options.collapsableAll && !this.collapsable.promiseOpen && this.collapsable.getExpanded().length < 2)
		) {
			return false
		}

		const event = new CustomEvent('collapse.collapsable', {
			bubbles: true,
			cancelable: true,
			detail: {
				data,
				collapsableEvent
			}
		})
		this.element.dispatchEvent(event)

		if (event.defaultPrevented && !force) {
			return false
		}

		return this.handleExpandCollapse('collapse', collapsableEvent, data)
	}

	public get isDefaultExpanded(): boolean {
		// If CollapsableItem uses conditional media query initialization, it is considered NOT expanded for the
		// purposes of parent Collapsable even though it actually is. This is an edge case for when group of Collapsable
		// uses collapsableAll option and some of the items are collapsable only at certain breakpoints.
		if (this.media && !this.media.matches) {
			return false
		}

		const defaultExpandedClass = this.element.classList.contains(this.collapsable.options.classNames.defaultExpanded)
		const mediaDataset = this.element.dataset.collapsableDefaultExpandedMedia

		if (defaultExpandedClass || !mediaDataset) {
			return defaultExpandedClass
		}

		const defaultExpandedMedia = window.matchMedia(mediaDataset)

		return defaultExpandedMedia.matches || defaultExpandedClass
	}

	public get isExpanded(): boolean {
		return this._isExpanded
	}

	private handleMediaChange(event: MediaQueryListEvent): void {
		if (event.matches) {
			this.initialize()
			this.collapsable.handleDefaultExpanded(this.media)
		} else {
			this.destroy()
		}
	}

	private initialize(): void {
		this.prepareDOM()
		this.addHandlers()
	}

	public destroy(): void {
		const { options } = this.collapsable

		// After destruction, the item is considered expanded. This is important for possible re-initialization if
		// collapsable uses conditional initialization with media queries.
		this._isExpanded = true

		this.element.classList.remove(options.classNames.collapsed)
		this.element.classList.remove(options.classNames.expanded)

		this.listenersMap.forEach((item: ListenersMapItem) => {
			item.element.removeEventListener(item.eventName, item.listener)
		})

		this.controlInteractiveElements.forEach((interactiveElement) => {
			if (interactiveElement.dataset.caCreated && interactiveElement.parentElement) {
				interactiveElement.parentElement.innerHTML = interactiveElement.innerHTML
			} else {
				interactiveElement.classList.remove(options.classNames.interactiveElement)
				this.originalAttributes.restore(interactiveElement, 'aria-controls')
				this.originalAttributes.restore(interactiveElement, 'aria-expanded')
				this.originalAttributes.restore(interactiveElement, 'role')
			}
		})

		this.boxElements.forEach((box) => {
			this.originalAttributes.restore(box, 'aria-hidden')
			this.originalAttributes.restore(box, 'hidden')
			delete box.dataset.collapsableState
		})

		this.element.dispatchEvent(new CustomEvent('destroy.collapsable', { bubbles: true }))

		this.originalAttributes.clear()
	}
}

declare global {
	interface HTMLElementEventMap {
		'expand.collapsable': CollapsableEvent
		'expanded.collapsable': CollapsableEvent
		'collapse.collapsable': CollapsableEvent
		'collapsed.collapsable': CollapsableEvent
		'destroy.collapsable': CustomEvent
	}

	interface DocumentEventMap {
		'expand.collapsable': CollapsableEvent
		'expanded.collapsable': CollapsableEvent
		'collapse.collapsable': CollapsableEvent
		'collapsed.collapsable': CollapsableEvent
		'destroy.collapsable': CustomEvent
	}
}
