const mongoose = require('mongoose');
const {Schema} = mongoose;
const review = new Schema({
  userId:{type:Schema.Types.ObjectId,required:true},
  itemId:{type:String,required:true},
  revision:{type:Number,required:true},
  questionId:{type:Schema.Types.ObjectId,required:true},
  lastSprintId:{type:String,required:true},
  reason:{type:String,enum:['incorrect','skipped','timeout']},
  tag:{type:String,enum:['concept gap','calculation','misread','ran out of time']},
  saved:{type:Boolean,default:false},
  reported:{type:Boolean,default:false},
  dueDay:String,
  correctDays:[String],
},{timestamps:true});
review.index({userId:1,itemId:1,revision:1},{unique:true});
review.index({userId:1,dueDay:1});
module.exports = mongoose.model('ReviewItem',review);
