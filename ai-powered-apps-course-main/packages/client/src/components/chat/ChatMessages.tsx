import { useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';

export type Message = {
   content: string;
   role: 'user' | 'bot';
};

type Props = {
   messages: Message[];
   searchTerm?: string;
};

const HighlightText = ({ text, term }: { text: string; term: string }) => {
   if (!term.trim()) return <>{text}</>;
   const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
   const regex = new RegExp(`(${escaped})`, 'gi');
   const parts = text.split(regex);
   return (
      <>
         {parts.map((part, i) =>
            regex.test(part) ? (
               <mark key={i} className="bg-yellow-300 text-black rounded px-0.5">
                  {part}
               </mark>
            ) : (
               part
            )
         )}
      </>
   );
};

const ChatMessages = ({ messages, searchTerm = '' }: Props) => {
   const lastMessageRef = useRef<HTMLDivElement | null>(null);
   const firstMatchRef = useRef<HTMLDivElement | null>(null);

   useEffect(() => {
      if (!searchTerm) {
         lastMessageRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
   }, [messages, searchTerm]);

   useEffect(() => {
      if (searchTerm) {
         firstMatchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
   }, [searchTerm]);

   const onCopyMessage = (e: React.ClipboardEvent) => {
      const selection = window.getSelection()?.toString().trim();
      if (selection) {
         e.preventDefault();
         e.clipboardData.setData('text/plain', selection);
      }
   };

   let firstMatchAssigned = false;

   return (
      <div className="flex flex-col gap-3">
         {messages.map((message, index) => {
            const isMatch =
               searchTerm.trim() !== '' &&
               message.content.toLowerCase().includes(searchTerm.toLowerCase());

            const isFirstMatch = isMatch && !firstMatchAssigned;
            if (isFirstMatch) firstMatchAssigned = true;

            return (
               <div key={index} className="flex flex-col gap-1">
                  <div
                     onCopy={onCopyMessage}
                     ref={(el) => {
                        if (isFirstMatch) firstMatchRef.current = el;
                        if (index === messages.length - 1) lastMessageRef.current = el;
                     }}
                     className={`px-3 py-1 max-w-md rounded-xl prose ${
                        message.role === 'user'
                           ? 'bg-blue-600 text-white self-end'
                           : 'bg-gray-100 text-black self-start'
                     } ${isMatch ? 'ring-2 ring-yellow-400' : ''}`}
                  >
                     {searchTerm ? (
                        <p className="whitespace-pre-wrap">
                           <HighlightText text={message.content} term={searchTerm} />
                        </p>
                     ) : (
                        <ReactMarkdown>{message.content}</ReactMarkdown>
                     )}
                  </div>
               </div>
            );
         })}
      </div>
   );
};

export default ChatMessages;
