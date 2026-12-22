import 'dotenv/config'
const getEnvValue = (key:string)=>{
    const value = process.env[key]
    return value;

}

export const getGeminiKey = ()=>{
    const values = {
        gemini_api_key: getEnvValue('GEMINI_API_KEY'),
        gemini_api_model: getEnvValue('GEMINI_API_MODEL'),
    }
    return values;
}

export const env = {
    mongo_user: process.env.DB_USER,
    mongo_password: process.env.DB_PASSWORD
}