import { GoogleGenAI } from "@google/genai";
import { Router } from "express";
import { getGeminiKey } from "../../config/env.ts";
import { resolve } from "node:dns";

export const chatRouter = Router()
const env = getGeminiKey()

const ai = new GoogleGenAI({ apiKey: env.gemini_api_key })

chatRouter.get('/general', async (req, res) => {
    const interation = await ai.interactions.create({
        model: "gemma-4-26b-a4b-it",
        input: "how earth rotates"

    })
    console.log(interation.output_text)
    res.send({
        message: "chat is comming soon"
    })
})

chatRouter.get("/stream", async (req, res) => {
    res.setHeader("Content-Type", "text/explain")

      const stream = await ai.interactions.create({
        model: "gemma-4-26b-a4b-it",
        input: "explain in one line: how tomato becomes red",
        stream: true

    })
    for await(const event of stream){
        console.log("explain",event)
    }

    console.log("streaming completted ")
    res.end();
})
// chatRouter.get("/stream", async (req, res) => {
//     res.setHeader("Content-Type", "text/explain")

//     const messages = [

//         "Hello",
//         "I am",
//         "streaming",
//         "a response",
//         "i am",
//         "learning express",
//         "streaming"

//     ]


//     for (const message of messages) {
//         console.log("sending chunk", message);
//         res.write(message + " ")
//         await new Promise((resolve) => setTimeout(resolve, 10000))
//     }
//     console.log("streaming completted ")
//     res.end();
// })