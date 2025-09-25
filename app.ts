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
const REDIRECT_URL = process.env.REDIRECT_URL || 'https://example.com';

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
        console.error('Error checking container status:', error);
        return null;
    }
}

async function startContainer(containerId: string): Promise<Container | null> {
    try {
        const container = await getDockerContainer();
        if (!container) {
            console.error(`Container with name ${CONTAINER_NAME} not found.`);
            return null;
        }
        return await graphqlClient.request<Container>(START_CONTAINER_MUTATION, { containerId: containerId });
    } catch (error) {
        console.error('Error starting container:', error);
        return null;
    }
}

async function stopContainer(containerId: string): Promise<Container | null> {
    try {
        const container = await getDockerContainer();
        if (!container) {
            console.error(`Container with name ${CONTAINER_NAME} not found.`);
            return null;
        }
        return await graphqlClient.request<Container>(STOP_CONTAINER_MUTATION, { containerId: containerId });
    } catch (error) {
        console.error('Error stopping container:', error);
        return null;
    }
}

app.get('/', async (req: Request, res: Response) => {
    try {
        console.log(`${new Date().toLocaleString()} - Request from ${req.headers['x-forwarded-for'] || req.ip}`);
        console.log(`Checking if container is running...`);

        const container = await getDockerContainer();

        if (container && container.state === 'RUNNING') {
            console.log(`Container is already running. Redirecting to ${REDIRECT_URL}`);
            return res.redirect(REDIRECT_URL);
        } else if (container) {
            console.log(`Container is not running. Attempting to start...`);
            const startSuccess = await startContainer(container.id);

            if (startSuccess) {
                setTimeout(async () => {
                    console.log(`Stopping container after timeout...`);
                    stopContainer(container.id);
                }, 30 * 60 * 1000);
                console.log(`Container started successfully. Redirecting to ${REDIRECT_URL}`);
                setTimeout(() => {
                    return res.redirect(REDIRECT_URL);
                }, 2000);
            } else {
                console.error(`Failed to start container`);
                return res.status(500).json({
                    error: 'Failed to start container',
                    message: `Could not start container. Please check the logs.`,
                    timestamp: new Date().toISOString()
                });
            }
        }
    } catch (error) {
        console.error('Error in main route:', error);
        return res.status(500).json({
            error: 'Internal server error',
            message: 'An unexpected error occurred while processing your request.',
            timestamp: new Date().toISOString()
        });
    }
});

app.listen(PORT);

export default app;