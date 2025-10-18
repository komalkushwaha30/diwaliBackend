// server.js -> REAL-TIME VERSION WITH WEBSOCKETS (FASTER UPDATE INTERVAL)

import express from 'express';
import puppeteer from 'puppeteer';
import cors from 'cors';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';

const app = express();
const PORT = process.env.PORT || 3000;

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// The interval for scraping the follower count (in milliseconds).
// I've lowered this to 15 seconds for faster testing.
// WARNING: Setting this too low (e.g., < 10 seconds) for a long time can lead to
// Instagram temporarily blocking your server's IP address.
const UPDATE_INTERVAL_MS = 15000; // Changed from 60000 to 15000

// 1. A variable to cache the latest follower data.
let cachedData = {
    username: 'digimationflight',
    followers: 0, // Start with 0
    fetchedAt: null,
    status: 'Initializing...'
};

app.use(cors());

async function scrapeFollowerCount(username) {
    const url = `https://www.instagram.com/${username}/`;
    let browser = null;
    console.log("🚀 Launching browser for background update...");

    try {
        browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        const page = await browser.newPage();
        await page.goto(url, { waitUntil: 'networkidle2' });

        const metaContent = await page.$eval(
            'meta[property="og:description"]',
            element => element.getAttribute('content')
        );

        const followerString = metaContent.split(' ')[0];
        let followerCount = 0;

        if (followerString.toLowerCase().includes('k')) {
            followerCount = parseFloat(followerString) * 1000;
        } else if (followerString.toLowerCase().includes('m')) {
            followerCount = parseFloat(followerString) * 1000000;
        } else {
            followerCount = parseInt(followerString.replace(/,/g, ''), 10);
        }

        if (isNaN(followerCount)) {
            throw new Error('Could not parse follower count.');
        }

        console.log(`✅ Background update success! Followers: ${followerCount}`);
        return followerCount;

    } catch (error) {
        console.error("❌ Background update failed:", error.message);
        return null;
    } finally {
        if (browser) {
            await browser.close();
        }
    }
}

function broadcastUpdate() {
    const dataString = JSON.stringify(cachedData);
    console.log(`📡 Broadcasting update to ${wss.clients.size} clients.`);
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(dataString);
        }
    });
}

async function updateFollowers() {
    const followers = await scrapeFollowerCount('digimationflight');
    
    if (followers !== null && followers !== cachedData.followers) {
        cachedData = {
            ...cachedData,
            followers: followers,
            fetchedAt: new Date().toISOString(),
            status: 'OK'
        };
        broadcastUpdate();
    } else if (followers === null) {
        cachedData.status = 'Failed to update';
    }
}

app.get('/getFollowers', (req, res) => {
    res.status(200).json(cachedData);
});

wss.on('connection', (ws) => {
    console.log('🤝 New client connected.');
    ws.send(JSON.stringify(cachedData));

    ws.on('close', () => {
        console.log('👋 Client disconnected.');
    });

    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
    });
});

server.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    
    console.log("Performing initial follower fetch...");
    updateFollowers();

    setInterval(updateFollowers, UPDATE_INTERVAL_MS);
    console.log(`Follower count will be updated every ${UPDATE_INTERVAL_MS / 1000} seconds.`);
});

