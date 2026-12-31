/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { HOME_URL } from '../src/shared/browser'
import { renderNavigation, renderTabs } from '../src/renderer/src/chrome'

describe('chrome rendering', () => {
  it('renders tabs and marks the active tab', () => {
    document.body.innerHTML = '<div id="tab-list"></div>'
    const tabList = document.getElementById('tab-list')
    if (!tabList) {
      throw new Error('missing tab list')
    }

    renderTabs(tabList, {
      activeTabId: 'b',
      tabs: [
        {
          id: 'a',
          url: HOME_URL,
          title: 'New Tab',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          error: null
        },
        {
          id: 'b',
          url: 'https://example.com/',
          title: 'Example',
          isLoading: true,
          canGoBack: true,
          canGoForward: false,
          error: null
        }
      ]
    })

    const tabs = [...tabList.querySelectorAll('.tab')]
    expect(tabs).toHaveLength(2)
    expect(tabs[1]?.classList.contains('active')).toBe(true)
    expect(tabs[1]?.textContent).toContain('Loading Example')
    expect((tabs[1] as HTMLElement).dataset.ask).toBe('tab')
    expect((tabs[1] as HTMLElement).dataset.askLabel).toBe('Example')
  })

  it('updates navigation buttons and hides the home URL', () => {
    document.body.innerHTML = `
      <button id="go-back"></button>
      <button id="go-forward"></button>
      <button id="reload"></button>
      <form id="address-form"><input id="address-input" /></form>
      <div data-region="page-surface"></div>
      <span id="status-page"></span>
      <div id="tab-list"></div>
      <button id="new-tab"></button>
    `

    const pageSurface = document.querySelector('[data-region="page-surface"]')
    if (!(pageSurface instanceof HTMLElement)) {
      throw new Error('missing page surface')
    }

    renderNavigation(
      {
        tabList: document.getElementById('tab-list') as HTMLElement,
        newTab: document.getElementById('new-tab') as HTMLButtonElement,
        back: document.getElementById('go-back') as HTMLButtonElement,
        forward: document.getElementById('go-forward') as HTMLButtonElement,
        reload: document.getElementById('reload') as HTMLButtonElement,
        addressForm: document.getElementById('address-form') as HTMLFormElement,
        addressInput: document.getElementById('address-input') as HTMLInputElement,
        pageSurface,
        statusPage: document.getElementById('status-page') as HTMLElement
      },
      {
        activeTabId: 'a',
        tabs: [
          {
            id: 'a',
            url: HOME_URL,
            title: 'New Tab',
            isLoading: false,
            canGoBack: false,
            canGoForward: true,
            error: null
          }
        ]
      }
    )

    expect((document.getElementById('go-back') as HTMLButtonElement).disabled).toBe(true)
    expect((document.getElementById('go-forward') as HTMLButtonElement).disabled).toBe(false)
    expect((document.getElementById('address-input') as HTMLInputElement).value).toBe('')
    expect(document.getElementById('status-page')?.textContent).toBe('New Tab')
  })
})
