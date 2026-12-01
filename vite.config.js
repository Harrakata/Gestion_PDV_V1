import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { createLogger, defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Titre de l'app pour l'onglet, le meta iOS et le manifeste PWA.
// Format : "GPDV <client>" (ex. "GPDV SONAL", "GPDV PMU Mali").
// Sur Vercel, VITE_CLIENT_NAME est présent dans process.env au moment du build.
const PRODUCT_NAME = 'GPDV';
const CLIENT_NAME = (process.env.VITE_CLIENT_NAME || '').trim();
const APP_TITLE = CLIENT_NAME && !/^(gpdv|gestion ?pdv)$/i.test(CLIENT_NAME)
	? `${PRODUCT_NAME} ${CLIENT_NAME}`
	: PRODUCT_NAME;

const configHorizonsViteErrorHandler = `
const observer = new MutationObserver((mutations) => {
	for (const mutation of mutations) {
		for (const addedNode of mutation.addedNodes) {
			if (
				addedNode.nodeType === Node.ELEMENT_NODE &&
				(
					addedNode.tagName?.toLowerCase() === 'vite-error-overlay' ||
					addedNode.classList?.contains('backdrop')
				)
			) {
				handleViteOverlay(addedNode);
			}
		}
	}
});

observer.observe(document.documentElement, {
	childList: true,
	subtree: true
});

function handleViteOverlay(node) {
	if (!node.shadowRoot) {
		return;
	}

	const backdrop = node.shadowRoot.querySelector('.backdrop');

	if (backdrop) {
		const overlayHtml = backdrop.outerHTML;
		const parser = new DOMParser();
		const doc = parser.parseFromString(overlayHtml, 'text/html');
		const messageBodyElement = doc.querySelector('.message-body');
		const fileElement = doc.querySelector('.file');
		const messageText = messageBodyElement ? messageBodyElement.textContent.trim() : '';
		const fileText = fileElement ? fileElement.textContent.trim() : '';
		const error = messageText + (fileText ? ' File:' + fileText : '');

		window.parent.postMessage({
			type: 'horizons-vite-error',
			error,
		}, '*');
	}
}
`;

const configHorizonsRuntimeErrorHandler = `
window.onerror = (message, source, lineno, colno, errorObj) => {
	const errorDetails = errorObj ? JSON.stringify({
		name: errorObj.name,
		message: errorObj.message,
		stack: errorObj.stack,
		source,
		lineno,
		colno,
	}) : null;

	window.parent.postMessage({
		type: 'horizons-runtime-error',
		message,
		error: errorDetails
	}, '*');
};
`;

const configHorizonsConsoleErrroHandler = `
const originalConsoleError = console.error;
console.error = function(...args) {
	originalConsoleError.apply(console, args);

	let errorString = '';

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg instanceof Error) {
			errorString = arg.stack || \`\${arg.name}: \${arg.message}\`;
			break;
		}
	}

	if (!errorString) {
		errorString = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
	}

	window.parent.postMessage({
		type: 'horizons-console-error',
		error: errorString
	}, '*');
};
`;

const configWindowFetchMonkeyPatch = `
const originalFetch = window.fetch;

window.fetch = function(...args) {
	const url = args[0] instanceof Request ? args[0].url : args[0];

	// Skip WebSocket URLs
	if (url.startsWith('ws:') || url.startsWith('wss:')) {
		return originalFetch.apply(this, args);
	}

	return originalFetch.apply(this, args)
		.then(async response => {
			const contentType = response.headers.get('Content-Type') || '';

			// Exclude HTML document responses
			const isDocumentResponse =
				contentType.includes('text/html') ||
				contentType.includes('application/xhtml+xml');

			if (!response.ok && !isDocumentResponse) {
					const responseClone = response.clone();
					const errorFromRes = await responseClone.text();
					const requestUrl = response.url;
					console.error(\`Fetch error from \${requestUrl}: \${errorFromRes}\`);
			}

			return response;
		})
		.catch(error => {
			if (!url.match(/\.html?$/i)) {
				console.error(error);
			}

			throw error;
		});
};
`;

const addTransformIndexHtml = {
	name: 'add-transform-index-html',
	transformIndexHtml(html) {
		// Injecte le nom du client dans le titre d'onglet et le titre PWA iOS.
		const htmlWithClientName = html
			.replace(/<title>[\s\S]*?<\/title>/, `<title>${APP_TITLE}</title>`)
			.replace(
				/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/,
				`$1${APP_TITLE}$2`
			);
		return {
			html: htmlWithClientName,
			tags: [
				{
					tag: 'script',
					attrs: { type: 'module' },
					children: configHorizonsRuntimeErrorHandler,
					injectTo: 'head',
				},
				{
					tag: 'script',
					attrs: { type: 'module' },
					children: configHorizonsViteErrorHandler,
					injectTo: 'head',
				},
				{
					tag: 'script',
					attrs: {type: 'module'},
					children: configHorizonsConsoleErrroHandler,
					injectTo: 'head',
				},
				{
					tag: 'script',
					attrs: { type: 'module' },
					children: configWindowFetchMonkeyPatch,
					injectTo: 'head',
				},
			],
		};
	},
};

console.warn = () => {};

const logger = createLogger()
const loggerError = logger.error

logger.error = (msg, options) => {
	if (options?.error?.toString().includes('CssSyntaxError: [postcss]')) {
		return;
	}

	loggerError(msg, options);
}

// Traduction à l'affichage : le JSX et les dates de l'application passent par src/i18n
// (les bibliothèques de node_modules gardent les versions d'origine).
const I18N_DIR = path.resolve(__dirname, 'src/i18n').replace(/\\/g, '/');
const I18N_MODULES = {
	'react/jsx-runtime': 'jsx-runtime.js',
	'react/jsx-dev-runtime': 'jsx-dev-runtime.js',
	'date-fns/locale': 'dateFnsLocale.js',
};
const appTranslation = {
	name: 'app-translation',
	enforce: 'pre',
	resolveId(source, importer) {
		if (!I18N_MODULES[source] || !importer) return null;
		const from = importer.replace(/\\/g, '/');
		if (from.includes('/node_modules/') || from.startsWith(I18N_DIR)) return null;
		return `${I18N_DIR}/${I18N_MODULES[source]}`;
	},
};

// Vérification du visage au pointage : modèles de la bibliothèque face-api, servis sous /models/face
// (copiés depuis node_modules : aucun fichier binaire dans le dépôt). Gardés hors-ligne après le
// premier usage (runtimeCaching ci-dessous).
const FACE_MODELS_DIR = path.resolve(__dirname, 'node_modules/@vladmandic/face-api/model');
const FACE_MODEL_FILES = [
	'tiny_face_detector_model-weights_manifest.json', 'tiny_face_detector_model.bin',
	'face_landmark_68_tiny_model-weights_manifest.json', 'face_landmark_68_tiny_model.bin',
	'face_recognition_model-weights_manifest.json', 'face_recognition_model.bin',
];
const faceModels = {
	name: 'face-models',
	configureServer(server) {
		server.middlewares.use('/models/face', (req, res, next) => {
			const file = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\//, '');
			if (!FACE_MODEL_FILES.includes(file)) return next();
			res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
			fs.createReadStream(path.join(FACE_MODELS_DIR, file)).pipe(res);
		});
	},
	generateBundle() {
		for (const file of FACE_MODEL_FILES) {
			this.emitFile({ type: 'asset', fileName: `models/face/${file}`, source: fs.readFileSync(path.join(FACE_MODELS_DIR, file)) });
		}
	},
};

export default defineConfig({
	customLogger: logger,
	// Cache séparé pour le serveur des tests simulés (playwright.local.config.ts).
	cacheDir: process.env.VITE_CACHE_DIR || 'node_modules/.vite',
	plugins: [
		appTranslation,
		faceModels,
		react(),
		addTransformIndexHtml,
		VitePWA({
			registerType: 'autoUpdate',
			includeAssets: ['apple-touch-icon.png'],
			manifest: {
				name: APP_TITLE,
				short_name: APP_TITLE,
				description: 'Gestion des points de vente : planning, pointage, paiements et maintenance.',
				lang: 'fr',
				theme_color: '#2563eb',
				background_color: '#ffffff',
				display: 'standalone',
				orientation: 'portrait',
				start_url: '/',
				scope: '/',
				icons: [
					{ src: '/brand/gpdv-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
					{ src: '/brand/gpdv-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
					{ src: '/brand/gpdv-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				],
			},
			workbox: {
				navigateFallback: 'index.html',
				// Ne pas intercepter le viewer Power BI ni les appels d'API
				navigateFallbackDenylist: [/^\/pbi-viewer/],
				globPatterns: ['**/*.{js,css,html,svg,png,webp,woff,woff2}'],
				// Dictionnaire anglais : téléchargé seulement par ceux qui l'utilisent, puis gardé hors-ligne.
				// Reconnaissance du visage (≈ 1,3 Mo) : téléchargée au premier pointage seulement.
				globIgnores: ['**/en-*.js', '**/face-api*.js'],
				runtimeCaching: [{
					urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/en-[\w-]+\.js$/.test(url.pathname),
					handler: 'CacheFirst',
					options: { cacheName: 'app-english', expiration: { maxEntries: 3 } },
				}, {
					urlPattern: ({ url, sameOrigin }) => sameOrigin && (/^\/models\/face\//.test(url.pathname) || /\/assets\/face-api[\w.-]*\.js$/.test(url.pathname)),
					handler: 'CacheFirst',
					options: { cacheName: 'face-models', expiration: { maxEntries: 12 } },
				}],
				maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
				// Le nouveau SW prend la main immédiatement (sinon l'ancien reste actif tant
				// que des onglets/PWA sont ouverts → ancien comportement de clic conservé).
				skipWaiting: true,
				clientsClaim: true,
				// Handlers Web Push (push / notificationclick) injectés dans le SW généré.
				// ⚠ Le suffixe ?v=N contourne le cache HTTP d'importScripts : À INCRÉMENTER
				//    à chaque modification de public/push-sw.js pour forcer sa prise en compte.
				importScripts: ['push-sw.js?v=6'],
			},
		}),
	],
	server: {
		cors: true,
		headers: {
			'Cross-Origin-Embedder-Policy': 'credentialless',
		},
		allowedHosts: true,
	},
	resolve: {
		extensions: ['.jsx', '.js', '.tsx', '.ts', '.json', ],
		alias: {
			'@': path.resolve(__dirname, './src'),
		},
	},
	build: {
		// Minification terser : on supprime console.* et debugger en prod
		minify: 'terser',
		terserOptions: {
			compress: {
				drop_console: true,
				drop_debugger: true,
				pure_funcs: ['console.log', 'console.info', 'console.debug', 'console.trace'],
			},
		},
		// Avertit si un chunk dépasse 600 KB (au lieu du défaut 500)
		chunkSizeWarningLimit: 600,
		rollupOptions: {
			output: {
				// Regroupement intelligent des dépendances en chunks séparés
				// pour optimiser le cache navigateur entre déploiements
				manualChunks: {
					'vendor-react'    : ['react', 'react-dom', 'react-router-dom'],
					'vendor-radix'    : [
						'@radix-ui/react-alert-dialog',
						'@radix-ui/react-avatar',
						'@radix-ui/react-checkbox',
						'@radix-ui/react-dialog',
						'@radix-ui/react-dropdown-menu',
						'@radix-ui/react-label',
						'@radix-ui/react-popover',
						'@radix-ui/react-radio-group',
						'@radix-ui/react-select',
						'@radix-ui/react-separator',
						'@radix-ui/react-slider',
						'@radix-ui/react-slot',
						'@radix-ui/react-tabs',
						'@radix-ui/react-toast',
						'@radix-ui/react-tooltip',
					],
					'vendor-supabase' : ['@supabase/supabase-js'],
					'vendor-charts'   : ['recharts'],
					'vendor-motion'   : ['framer-motion'],
					'vendor-icons'    : ['lucide-react'],
					'vendor-date'     : ['date-fns', 'react-day-picker'],
					'vendor-powerbi'  : ['powerbi-client', '@azure/msal-browser'],
				},
			},
		},
	},
});
