import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  zip: {
    excludeSources: ['test-results/**', 'playwright-report/**'],
  },
  manifest: ({ browser }) => {
    const base = {
      name: 'Form Filler',
      description:
        'Local-first universal form filler that detects fields, fills confident matches, and learns eligible submitted answers.',
      version: '1.0.0',
      minimum_chrome_version: browser === 'firefox' ? undefined : '116',
      permissions: ['scripting', 'storage', 'activeTab'],
      optional_host_permissions: ['http://*/*', 'https://*/*'],
      host_permissions: [],
      icons: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        96: 'icon/96.png',
        128: 'icon/128.png',
      },
      action: {
        default_title: 'Form Filler',
        default_icon: {
          16: 'icon/16.png',
          32: 'icon/32.png',
          48: 'icon/48.png',
          96: 'icon/96.png',
          128: 'icon/128.png',
        },
      },
      options_ui: {
        page: 'options.html',
        open_in_tab: true,
      },
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'self';",
      },
    };

    if (browser === 'firefox') {
      return {
        ...base,
        minimum_chrome_version: undefined,
        browser_specific_settings: {
          gecko: {
            id: 'form-filler@local.extension',
            strict_min_version: '140.0',
            data_collection_permissions: {
              required: ['none'],
            },
          },
        },
      };
    }

    return base;
  },
  hooks: {
    'build:manifestGenerated': (_wxt, manifest) => {
      // Guarantee zero static host_permissions — all HTTP/HTTPS access is opt-in.
      delete manifest.host_permissions;
      // Ensure runtime-registered content scripts never leak into static manifest.
      if (manifest.content_scripts && manifest.content_scripts.length === 0) {
        delete manifest.content_scripts;
      }
    },
  },
});
