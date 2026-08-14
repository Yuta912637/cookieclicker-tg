require('dotenv').config();
const bot = require('./bot');
const fastify = require('./server');

const start = async () => {
    try {
        const PORT = process.env.PORT || 3000;
        await fastify.listen({ port: PORT, host: '0.0.0.0' });
        console.log(`Server listening on port ${PORT}`);

        // Start bot after server, without awaiting (long polling)
        bot.start({
            onStart: (botInfo) => {
                console.log(`Bot @${botInfo.username} started!`);
            }
        });
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
};

start();
