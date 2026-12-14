import express, { type Request, type Response } from 'express';

const AvailabilityRouter = express.Router();


AvailabilityRouter.get('/', (req: Request, res: Response) => {
  res.send('server is available not avaialable');
});

AvailabilityRouter.get("/events",(req, res)=>{
    res.send({message: "tom tom"})
})

export default AvailabilityRouter;