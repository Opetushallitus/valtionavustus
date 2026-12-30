const path = require('path')
const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin')
const {
  html: { HtmlModulesPlugin },
} = require('webpack')

// webpack writes script URLs relative to the page, but the pages are served from nested paths
const absoluteScriptUrls = (publicPath) => (compiler) => {
  compiler.hooks.compilation.tap('AbsoluteScriptUrls', (compilation) => {
    const { transformTags } = HtmlModulesPlugin.getCompilationHooks(compilation)
    transformTags.tap('AbsoluteScriptUrls', (tags) => {
      for (const { tag, attrs } of tags) {
        if (tag === 'script') {
          attrs.src = `${publicPath}${attrs.src}`
        }
      }
    })
  })
}

const makeConfig = (componentName, pages) => {
  const basedir = path.resolve(__dirname, `va-${componentName}`)
  const env = process.env.NODE_ENV || 'development'
  const isProduction = env === 'production'
  const devtool = isProduction ? 'source-map' : 'eval'
  return {
    mode: env,
    devtool,
    entry: Object.fromEntries(
      pages.map((page) => [page, path.resolve(basedir, `web/html/${page}.html`)])
    ),
    output: {
      path: path.resolve(basedir, `../server/resources/public/${componentName}`),
      filename: isProduction ? 'js/[name].[contenthash].js' : 'js/[name].js',
      htmlFilename: '[name].html',
      html: { scriptLoading: 'blocking' },
    },
    module: {
      parser: {
        html: {
          chunkName: '[name]',
          sources: [{ tag: 'script', attribute: 'src', type: 'script' }],
        },
      },
      rules: [
        {
          test: /\.(ts)x?$/,
          exclude: /node_modules/,
          loader: 'ts-loader',
        },
        {
          test: /\.jsx?$/,
          include: ['web/', '../soresu-form/web/'].map((m) => path.resolve(basedir, m)),
          use: {
            loader: 'babel-loader',
            options: {
              cacheDirectory: true,
            },
          },
        },
        {
          test: /\.css$/,
          use: [
            { loader: 'style-loader' },
            {
              loader: 'css-loader',
              options: {
                modules: {
                  auto: /\.module\.\w+$/i,
                  localIdentName: '[local]__[hash:base64]',
                },
              },
            },
            {
              loader: 'postcss-loader',
              options: {
                postcssOptions: {
                  plugins: [
                    [
                      'postcss-preset-env',
                      {
                        // Options
                        stage: 2,
                        features: {
                          'nesting-rules': true,
                        },
                      },
                    ],
                  ],
                },
              },
            },
          ],
        },
        {
          test: /\.(?:png|gif|jpe?g|svg)$/,
          type: 'asset/inline',
        },
      ],
    },
    plugins: [new ForkTsCheckerWebpackPlugin(), absoluteScriptUrls(`/${componentName}/`)],
    resolve: {
      alias: {
        'soresu-form': path.resolve(basedir, '../soresu-form'),
      },
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
    },
    optimization: {
      splitChunks: {
        cacheGroups: {
          commons: {
            test: /soresu-form/,
            name: 'commons',
            chunks: 'all',
          },
        },
      },
    },
  }
}

module.exports = [
  makeConfig('hakija', ['index', 'login', 'muutoshakemus', 'selvitys', 'yhteystiedot']),
  makeConfig('virkailija', ['admin', 'codevalues', 'index', 'login', 'search', 'summary']),
]
