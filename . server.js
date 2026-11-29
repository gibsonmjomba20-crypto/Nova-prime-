require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const NodeCache = require('node-cache');

const app = express();
const cache = new NodeCache({ stdTTL: 3600 }); // 1 hour cache

app.use(cors({ origin: '*' }));
app.use(express.json());

const TMDB_API = process.env.TMDB_API_KEY || '04c35731a5ee918f014970082a0088b1';
const MOVIEBOX_API = 'https://moviebox-api-tau.vercel.app';

// ============================================================================
// 1. HEALTH CHECK
// ============================================================================
app.get('/api/v1/health', (req, res) => res.json({ success: true, status: 'online' }));

// ============================================================================
// 2. TMDB DISCOVERY (For Homepage)
// ============================================================================
app.get('/api/v1/discover', async (req, res) => {
    try {
        const { type = 'movie', category = 'trending', page = 1 } = req.query;
        const cacheKey = `cat_${type}_${category}_${page}`;
        const cached = cache.get(cacheKey);
        if (cached) return res.json(cached);

        let url = `https://api.themoviedb.org/3/discover/${type}?api_key=${TMDB_API}&page=${page}&sort_by=popularity.desc`;
        if (category === 'dubbed') {
            url += `&with_original_language=ja|ko|zh|es|fr|hi|tr|de|it|pt&language=en-US`;
        }

        const response = await axios.get(url);
        const data = { success: true, results: response.data.results };
        cache.set(cacheKey, data);
        res.json(data);
    } catch (error) {
        res.status(500).json({ success: false, error: "Catalogue unavailable" });
    }
});

// ============================================================================
// 3. MOVIEBOX SEARCH (Find the movie ID)
// ============================================================================
app.get('/api/v1/moviebox/search', async (req, res) => {
    const { query } = req.query;
    if (!query) return res.status(400).json({ error: "Query required" });

    try {
        const response = await axios.get(`${MOVIEBOX_API}/search?query=${encodeURIComponent(query)}`);
        res.json({ success: true, results: response.data });
    } catch (error) {
        res.status(500).json({ success: false, error: "MovieBox search failed" });
    }
});

// ============================================================================
// 4. MOVIEBOX STREAM (Get direct MP4 link)
// ============================================================================
app.get('/api/v1/moviebox/stream', async (req, res) => {
    const { id, season = 0, episode = 0 } = req.query;
    if (!id) return res.status(400).json({ error: "ID required" });

    try {
        const response = await axios.get(`${MOVIEBOX_API}/stream?id=${id}&season=${season}&episode=${episode}`);
        const data = response.data;
        
        // Extract URL flexibly depending on the API response format
        const url = data.url || data.streamUrl || data.play || data.link;
        
        if (url) {
            return res.json({ 
                success: true, 
                sources: [{
                    provider: 'MovieBox',
                    url: url,
                    type: url.includes('.mp4') ? 'mp4' : 'hls',
                    referer: 'https://moviebox.ph/'
                }]
            });
        }
        res.status(404).json({ success: false, error: "No stream found" });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch stream" });
    }
});

// ============================================================================
// 5. VIDEO PROXY (The Fix for "Stream Failed to Load")
// ============================================================================
app.get('/api/v1/proxy-video', async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).send("URL required");

    try {
        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: {
                // MovieBox blocks direct access. This header spoofs it.
                'Referer': 'https://moviebox.ph/', 
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': '*/*'
            }
        });

        res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');
        res.setHeader('Access-Control-Allow-Origin', '*');
        
        response.data.pipe(res);
    } catch (error) {
        res.status(500).send("Proxy failed");
    }
});

// ============================================================================
// 6. SPORTS
// ============================================================================
app.get('/api/v1/sports', async (req, res) => {
    try {
        const espnRes = await axios.get('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard');
        res.json({ success: true, events: espnRes.data.events || [] });
    } catch (error) { 
        res.status(500).json({ success: false, error: "Sports Error" }); 
    }
});

// ============================================================================
// START SERVER
// ============================================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 STREAMNOVA JS running on port ${PORT}`));
