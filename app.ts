import 'dotenv/config';
import express, { Request, Response, Application } from 'express';
import { GraphQLClient, gql } from 'graphql-request';

interface Container {
    id: string;
    names: string;
    state: string;
}

interface Docker {
    containers: Container[];
}

interface CheckContainerResponse {
    docker: Docker | null;
}

const app: Application = express();
const PORT = process.env.PORT || 3000;

const GRAPHQL_ENDPOINT = process.env.GRAPHQL_ENDPOINT || 'http://localhost:4000/graphql';
const CONTAINER_NAME = process.env.CONTAINER_NAME || '/container_name';
const graphqlClient = new GraphQLClient(GRAPHQL_ENDPOINT, {
    headers: { 'x-api-key': process.env.API_KEY || '' }
});
const TIMEOUT_DURATION = parseInt(process.env.TIMEOUT_DURATION || '30') * 60 * 1000; // Default: 30 minutes
const COOKIE_NAME = process.env.COOKIE_NAME || 'containerStarted';

// Track when container was started
let containerStartTime: number | null = null;

const CHECK_CONTAINER_QUERY = gql`
    query getDockerContainers {
        docker {
            containers(skipCache: true) {
                id
                names
                state
            }
        }
    }
`;

const START_CONTAINER_MUTATION = gql`
    mutation StartNeko($containerId: PrefixedID!){
        docker {
            start(id: $containerId) {
                id
                names
                state
            }
        }
    }
`;

const STOP_CONTAINER_MUTATION = gql`
    mutation StopNeko($containerId: PrefixedID!){
        docker {
            stop(id: $containerId) {
                id
                names
                state
            }
        }
    }
`;

async function getDockerContainer(): Promise<Container | null> {
    try {
        const data = await graphqlClient.request<CheckContainerResponse>(CHECK_CONTAINER_QUERY);
        return data.docker?.containers.find(container => container.names.includes(CONTAINER_NAME)) || null;
    } catch (error) {
        console.error(`${new Date().toLocaleString()} - Error checking container status:`, error);
        return null;
    }
}

async function startContainer(containerId: string): Promise<Container | null> {
    try {
        const container = await getDockerContainer();
        if (!container) {
            console.error(`${new Date().toLocaleString()} - Container with name ${CONTAINER_NAME} not found.`);
            return null;
        }
        return await graphqlClient.request<Container>(START_CONTAINER_MUTATION, { containerId: containerId });
    } catch (error) {
        console.error(`${new Date().toLocaleString()} - Error starting container:`, error);
        return null;
    }
}

async function stopContainer(containerId: string): Promise<Container | null> {
    try {
        const container = await getDockerContainer();
        if (!container) {
            console.error(`${new Date().toLocaleString()} - Container with name ${CONTAINER_NAME} not found.`);
            return null;
        }
        return await graphqlClient.request<Container>(STOP_CONTAINER_MUTATION, { containerId: containerId });
    } catch (error) {
        console.error(`${new Date().toLocaleString()} - Error stopping container:`, error);
        return null;
    }
}

app.get('/', async (req: Request, res: Response) => {
    try {
        console.log(`${new Date().toLocaleString()} - Request from ${req.headers['x-forwarded-for'] || req.ip}`);

        const container = await getDockerContainer();

        if (container && container.state === 'RUNNING') {
            console.log(`${new Date().toLocaleString()} - Container is already running.`);
            let cookieDuration = TIMEOUT_DURATION;
            if (containerStartTime) {
                const elapsed = Date.now() - containerStartTime;
                cookieDuration = Math.max(0, TIMEOUT_DURATION - elapsed);
            }
            res.cookie(COOKIE_NAME, 'true', { maxAge: cookieDuration });
            return res.redirect('/');
        } else if (container) {
            console.log(`${new Date().toLocaleString()} - Container is not running. Attempting to start...`);
            const startSuccess = await startContainer(container.id);

            if (startSuccess) {
                containerStartTime = Date.now();
                setTimeout(async () => {
                    console.log(`${new Date().toLocaleString()} - Stopping container after timeout...`);
                    await stopContainer(container.id);
                    containerStartTime = null;
                }, TIMEOUT_DURATION);
                console.log(`${new Date().toLocaleString()} - Container started successfully.`);
                setTimeout(() => {
                    res.cookie(COOKIE_NAME, 'true', { maxAge: TIMEOUT_DURATION });
                    return res.redirect('/');
                }, 2000);
            } else {
                console.error(`${new Date().toLocaleString()} - Failed to start container`);
                return res.status(500).json({
                    error: 'Failed to start container',
                    message: `Could not start container. Please check the logs.`,
                    timestamp: new Date().toISOString()
                });
            }
        }
    } catch (error) {
        console.error(`${new Date().toLocaleString()} - Error in main route:`, error);
        return res.status(500).json({
            error: 'Internal server error',
            message: 'An unexpected error occurred while processing your request.',
            timestamp: new Date().toISOString()
        });
    }
});

app.listen(PORT);

export default app;