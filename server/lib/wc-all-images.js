module.exports = function createAllImagesHandler(wcP, wcLog, wcCfg, requireAuth) {
  return [
    requireAuth,
    async (req, res) => {
      try {
        const ts = Date.now();
        let page = 1, allProducts = [], pageErrors = 0;
        while (true) {
          let data;
          try {
            data = await wcP('GET', `products?page=${page}&per_page=100&_t=${ts}`);
          } catch (e) {
            wcLog.warn('all-images.page.error', { page, error: e.message });
            pageErrors++;
            if (pageErrors >= 3) break;
            page++;
            continue;
          }
          if (!Array.isArray(data)) break;
          if (data.length === 0) break;
          allProducts = allProducts.concat(data);
          page++;
        }
        wcLog.info('all-images.products', { pages: page - 1, products: allProducts.length, errors: pageErrors });
        const imageMap = {};
        allProducts.forEach(p => {
          (p.images || []).forEach(img => {
            if (img.src && !imageMap[img.src]) {
              imageMap[img.src] = { src: img.src, name: img.name || p.name || 'Product Image' };
            }
          });
        });
        const variableProducts = allProducts.filter(p => p.type === 'variable');
        if (variableProducts.length > 0) {
          const varResults = await Promise.all(variableProducts.map(p =>
            wcP('GET', `products/${p.id}/variations?per_page=100&_t=${ts}`).catch(() => [])
          ));
          varResults.forEach((variations, idx) => {
            if (!Array.isArray(variations)) return;
            const parent = allProducts.find(p => p.id === variableProducts[idx].id);
            if (!parent) return;
            variations.forEach(v => {
              if (!v.image || !v.image.src || imageMap[v.image.src]) return;
              const varLabel = Array.isArray(v.attributes) ? v.attributes.map(a => a.option).join(', ') : '';
              imageMap[v.image.src] = {
                src: v.image.src,
                name: v.image.name || (parent.name + (varLabel ? ' - ' + varLabel : '')) || 'Variation Image'
              };
            });
          });
        }
        try {
          const cfg = wcCfg();
          const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
          const fetchMedia = async (authHeader) => {
            let mp = 1, seen = 0;
            while (true) {
              let mediaUrl = baseUrl + '/wp-json/wp/v2/media?per_page=100&page=' + mp + '&_t=' + ts;
              const opts = { headers: { 'Accept': 'application/json' } };
              if (authHeader) opts.headers['Authorization'] = authHeader;
              let mr = await fetch(mediaUrl, opts);
              if (mr.status === 404) {
                mediaUrl = baseUrl + '?rest_route=/wp/v2/media&per_page=100&page=' + mp + '&_t=' + ts;
                if (authHeader) opts.headers['Authorization'] = authHeader;
                mr = await fetch(mediaUrl, opts);
              }
              if (!mr.ok) break;
              const media = await mr.json();
              if (!Array.isArray(media) || media.length === 0) break;
              media.forEach(item => {
                const src = item.source_url;
                if (src && !imageMap[src]) {
                  imageMap[src] = { src, name: item.alt_text || item.title?.rendered || 'Media Image' };
                }
              });
              seen += media.length;
              mp++;
            }
            return seen;
          };
          let mediaCount = 0;
          if (cfg.wpUsername && cfg.wpAppPassword) {
            const wpauth = 'Basic ' + Buffer.from(cfg.wpUsername + ':' + cfg.wpAppPassword).toString('base64');
            mediaCount = await fetchMedia(wpauth);
          } else {
            try { mediaCount = await fetchMedia(null); } catch (_) { }
          }
          if (mediaCount > 0) wcLog.info('all-images.media', { count: mediaCount });
        } catch (_) { /* media skipped */ }
        const images = Object.values(imageMap);
        wcLog.info('all-images.result', { images: images.length });
        res.json({ ok: true, images });
      } catch (e) {
        wcLog.error('all-images.failed', e.message);
        res.status(400).json({ ok: false, error: e.message });
      }
    }
  ];
};
