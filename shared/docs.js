const fs = require('node:fs');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');

function mountDocs(app, specPath) {
  const spec = YAML.parse(fs.readFileSync(specPath, 'utf8'));
  app.get('/openapi.json', (req, res) => res.json(spec));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: spec.info.title }));
}

module.exports = { mountDocs };
